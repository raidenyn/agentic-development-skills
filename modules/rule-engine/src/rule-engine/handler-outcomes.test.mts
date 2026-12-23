// What the engine reports: one harness.rule record for each rule that acted on an event.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fakeRepo } from '../../../../tests/support/temp.mts';
import { HANG_GUARD_MS } from '../../../../tests/support/process.mts';
import { createRuleEngineHandler } from './handler.mts';
import type { PluginSet } from './lib/plugin-set.types.mts';
import type { RulePlugin } from '../../api/lib/plugin.types.mts';
import type { Rule } from './lib/rules.types.mts';
import type { EventPayload } from '../../../hook-runtime/api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../telemetry/api/lib/telemetry.types.mts';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const rule = (over: Partial<Rule> = {}): Rule => ({
  path: '.agents/hooked-rules/r.md',
  name: 'r.md',
  sha256: '0'.repeat(64),
  pointer: 'p',
  skills: [],
  commands: [],
  gates: [],
  stops: [],
  protects: [],
  requires: [],
  exempt: [],
  body: 'Body.',
  ...over,
});
const gate = (source: string) => ({ source, regex: new RegExp(source) });
const set = (...plugins: RulePlugin[]): PluginSet => ({
  plugins: plugins.map((plugin, i) => ({ tool: `t${i}`, rules: [], plugin })),
  issues: [],
});

async function setup(rules: Rule[], plugins: PluginSet = set()) {
  const r = await fakeRepo();
  cleanups.push(r.cleanup);
  const handler = createRuleEngineHandler({ plugins, loadRules: () => ({ rules, errors: [] }) });
  const reported: HarnessEventRecord[][] = [];
  const proofs: (string | null)[] = [];
  const ctx: any = {
    repoRoot: r.dir,
    host: 'claude-code',
    sessionId: 's1',
    agentId: 'main',
    deadline: Date.now() + HANG_GUARD_MS,
    signal: new AbortController().signal,
    stateDir: `${r.dir}/.state/main`,
    config: { stops: ['first-open', 'second-open'] },
    lock: undefined,
    proof: async () => proofs.shift() ?? null,
    report: (records: HarnessEventRecord[]) => reported.push(records),
    trace: () => {},
    failClosed: () => {},
  };
  const run = (event: Record<string, unknown>) =>
    handler.handle({ host: 'claude-code', ...event } as unknown as EventPayload, ctx) as Promise<any>;
  const fields = () => reported.flat().map((record) => record.fields);
  return { run, ctx, reported, proofs, fields };
}

const shell = (command: string, type = 'tool.before') => ({
  type,
  tool: { name: 'Bash', kind: 'shell', input: {}, callId: 'c1' },
  command,
  ok: true,
});
const record = (name: string, moment: string, outcome: string) => ({ rule: name, moment, outcome });

test('a delivery reports skill delivered', async () => {
  const s = await setup([rule({ skills: ['s'] })]);
  await s.run({ ...shell('x', 'tool.after'), skill: 's' });
  assert.deepEqual(s.fields(), [record('r', 'skill', 'delivered')]);
  assert.equal(s.reported.length, 1);
});

test('a deny-once gate reports denied, then passed, then nothing', async () => {
  const s = await setup([rule({ gates: [gate('git push')] })]);
  for (let i = 0; i < 3; i++) await s.run(shell('git push'));
  assert.deepEqual(s.fields(), [record('r', 'gate', 'denied'), record('r', 'gate', 'passed')]);
  assert.equal(s.reported.length, 2);
});

const needing = rule({ gates: [gate('git push')], requires: ['ok'] });

test('a proof gate reports denied each time and passed when it holds', async () => {
  const s = await setup([needing]);
  s.proofs.push('ok: no', 'ok: no', null);
  for (let i = 0; i < 3; i++) await s.run(shell('git push'));
  assert.deepEqual(s.fields(), [
    record('r', 'proof', 'denied'),
    record('r', 'proof', 'denied'),
    record('r', 'proof', 'passed'),
  ]);
});

test('a deny-once rule and a failing proof rule report one record each', async () => {
  const s = await setup([rule({ name: 'a.md', gates: [gate('git push')] }), { ...needing, name: 'b.md' }]);
  s.proofs.push('ok: no');
  await s.run(shell('git push'));
  assert.deepEqual(s.fields(), [record('b', 'proof', 'denied'), record('a', 'gate', 'denied')]);
  assert.equal(s.reported.length, 1);
});

test('a lost ledger lock still reports the proof denial once', async () => {
  const s = await setup([needing]);
  s.ctx.lock = { acquire: async () => null };
  s.proofs.push('ok: no');
  assert.ok((await s.run(shell('git push')))?.deny);
  assert.deepEqual(s.fields(), [record('r', 'proof', 'denied')]);
});

test('a protected edit reports one denied per rule', async () => {
  const s = await setup([rule({ name: 'a.md', protects: ['dist'] }), rule({ name: 'b.md', protects: ['dist'] })]);
  const edit = { type: 'tool.before', tool: { name: 'Edit', kind: 'edit', input: {}, callId: 'c2' } };
  await s.run({ ...edit, files: ['dist/x'] });
  assert.deepEqual(s.fields(), [record('a', 'protect', 'denied'), record('b', 'protect', 'denied')]);
});

const stopPlugin = (name: string): RulePlugin => ({
  stops: { [name]: { peek: () => true, next: () => ({ key: 'k', line: name }) } },
});
const turnEnd = { type: 'turn.end', background: 0 };

test('a turn end blocked by two stops of one rule reports one blocked', async () => {
  const s = await setup(
    [rule({ stops: ['first-open', 'second-open'] })],
    set(stopPlugin('first-open'), stopPlugin('second-open')),
  );
  const result = await s.run(turnEnd);
  assert.ok(result.block);
  assert.equal('rules' in result, false);
  assert.deepEqual(s.fields(), [record('r', 'stop', 'blocked')]);
});

test('a stop rule left out by the cap is not reported', async () => {
  const rules = ['a.md', 'b.md', 'c.md'].map((name) => rule({ name, stops: ['first-open'], body: 'x'.repeat(4000) }));
  const s = await setup(rules, set(stopPlugin('first-open')));
  await s.run(turnEnd);
  assert.deepEqual(s.fields(), [record('a', 'stop', 'blocked'), record('b', 'stop', 'blocked')]);
});

test('an event that matches no rule reports nothing', async () => {
  const s = await setup([rule({ gates: [gate('git push')] })]);
  await s.run(shell('ls'));
  assert.deepEqual(s.reported, []);
});

test('an aborted gate reports nothing for a deny-once rule', async () => {
  const s = await setup([rule({ gates: [gate('git push')] })]);
  const aborted = new AbortController();
  aborted.abort();
  s.ctx.signal = aborted.signal;
  await s.run(shell('git push'));
  assert.deepEqual(s.reported, []);
});

test("a guard's denial reports nothing", async () => {
  const s = await setup(
    [rule({ gates: [gate('git push')] })],
    set({ guard: { before: async () => ({ deny: 'no' }) } }),
  );
  assert.equal((await s.run(shell('git push'))).deny, 'no');
  assert.deepEqual(s.reported, []);
});

test('a throwing report leaves the denial unchanged', async () => {
  const quiet = await setup([rule({ gates: [gate('git push')] })]);
  const expected = (await quiet.run(shell('git push'))).deny;
  const s = await setup([rule({ gates: [gate('git push')] })]);
  s.ctx.report = () => {
    throw new Error('closed');
  };
  assert.equal((await s.run(shell('git push'))).deny, expected);
});

test("a subagent's record holds its agent id", async () => {
  const s = await setup([rule({ gates: [gate('git push')] })]);
  s.ctx.agentId = 'agent-1';
  await s.run(shell('git push'));
  assert.equal(s.reported[0]?.[0]?.agentId, 'agent-1');
});

// A proof that resolves after the event was aborted: the given value is what it answered.
async function abortedDuringProof(answer: string | null) {
  const s = await setup([needing]);
  const controller = new AbortController();
  s.ctx.signal = controller.signal;
  s.ctx.proof = async () => {
    controller.abort();
    return answer;
  };
  return { s, result: await s.run(shell('git push')) };
}

test('an event aborted while its proofs held reports no passed', async () => {
  const { s, result } = await abortedDuringProof(null);
  assert.equal(result, null);
  assert.deepEqual(s.reported, []);
});

test('an event aborted while a proof failed still reports the denial it returns', async () => {
  const { s, result } = await abortedDuringProof('ok: no');
  assert.ok(result?.deny);
  assert.deepEqual(s.fields(), [record('r', 'proof', 'denied')]);
});

test('a runtime without a report function gets the same denial', async () => {
  const s = await setup([rule({ gates: [gate('git push')] })]);
  delete s.ctx.report;
  assert.ok((await s.run(shell('git push')))?.deny);
});
