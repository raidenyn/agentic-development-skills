// Both guard plug-ins beside the engine, all four built tools installed (spec "Plug-in contract"): the
// order of their denies, the one release of their two stop records, and a damaged plug-in beside a
// healthy one.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { installTool } from '../../../modules/hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../support/assets.mts';
import { tempRepo } from '../../support/temp.mts';

const CONFIG = {
  stops: ['conductor-phase-open', 'superspec-finalize-pending'],
  rules: ['conductor-run', 'superspec-finalize'],
};
const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// A repo with the four tools installed, an open run mark and a change that waits for finalize.
async function installed() {
  const r = await tempRepo();
  cleanups.push(r.cleanup);
  for (const sourceDir of [ASSETS.hookRuntime, ASSETS.ruleEngine, ASSETS.conductorGuards, ASSETS.superspecGuards]) {
    const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
    assert.equal(res.code, 0, res.messages.join('\n'));
  }
  await r.write('.agents/harness.json', JSON.stringify({ 'rule-engine': CONFIG }));
  await r.write('openspec/changes/add-x/apply.md', '# Apply\n\n**Iteration**: 1\n');
  const mark = join(r.dir, '.git', 'agent-harness', 'conductor-run.json');
  mkdirSync(dirname(mark), { recursive: true });
  writeFileSync(mark, JSON.stringify({ launchKey: 'o/r#1 attempt 1', phase: 'implement', handoff: null }));
  return r;
}

// The installed engine under the installed runtime, as a fresh worker loads it.
async function runtime(root: string) {
  const tool = (...parts: string[]) => import(pathToFileURL(join(root, '.agents', 'harness', ...parts)).href);
  const { createRuntime } = await tool('hook-runtime', 'lib', 'runtime.mjs');
  const { default: handler } = await tool('rule-engine', 'handler.mjs');
  const made = createRuntime({ repoRoot: root, host: 'claude-code', handlers: [handler] });
  return (event: object) => made.dispatch(structuredClone(event), { sessionId: 's1', agentId: 'main' });
}

const agent = (callId: string, background: boolean) => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Agent', kind: 'other', input: { prompt: 'write it', run_in_background: background }, callId },
});
const armed = [
  {
    type: 'tool.after',
    host: 'claude-code',
    tool: { name: 'Skill', kind: 'skill', input: {} },
    skill: 'openspec-apply-change',
    skillVia: 'call',
    ok: true,
  },
  {
    type: 'tool.after',
    host: 'claude-code',
    tool: { name: 'Bash', kind: 'shell', input: { command: 'openspec status --change add-x' } },
    command: 'openspec status --change add-x',
    ok: true,
  },
];
const turnEnd = { type: 'turn.end', host: 'claude-code', background: 0 };
const session = (root: string) =>
  JSON.parse(readFileSync(join(root, '.git/agent-harness/rule-engine/sessions/claude-code-s1/session.json'), 'utf8'));

test('the foreground deny comes before the child guard, which records no child for the call', async () => {
  const r = await installed();
  const send = await runtime(r.dir);
  const first = await send(agent('toolu_1', false));
  assert.equal(first.deny, undefined, 'the foreground writer starts');

  const second = await send(agent('toolu_2', true));
  assert.match(second.deny, /^conductor-guards: /);
  assert.ok(!second.deny.includes('superspec-guards:'), second.deny);
  const children = session(r.dir).plugins['superspec-guards'].children;
  assert.deepEqual(
    children.map((entry: any) => entry.callId),
    ['toolu_1'],
  );
});

test('one release removes the records of both stops, and both block again', async () => {
  const r = await installed();
  const send = await runtime(r.dir);
  for (const event of armed) await send(event);

  const out = await send(turnEnd);
  assert.match(out.block, /Conductor run `o\/r#1 attempt 1`/);
  assert.match(out.block, /Change `add-x` has an apply receipt/);
  assert.equal(session(r.dir).stops.length, 2);

  await out.release();
  assert.deepEqual(session(r.dir).stops, []);
  const again = await send(turnEnd);
  assert.equal(again.block, out.block);
});

test('a damaged plug-in is reported and left out, and the healthy one still acts', async () => {
  const r = await installed();
  appendFileSync(join(r.dir, '.agents/harness/conductor-guards/plugin.mjs'), '\n// edited\n');
  const send = await runtime(r.dir);

  const start = await send({ type: 'session.start', host: 'claude-code', source: 'startup' });
  assert.match(start.context, /conductor-guards/);
  for (const event of armed) await send(event);
  const out = await send(turnEnd);
  assert.match(out.block, /Change `add-x` has an apply receipt/);
  assert.doesNotMatch(out.block, /Conductor run/);
});
