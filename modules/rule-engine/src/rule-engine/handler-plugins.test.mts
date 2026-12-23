// The engine with fake plug-ins (design D4): the calls each event makes, a plug-in's proof, the stops,
// the session slots and which locks a delivery takes.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { after, test } from 'node:test';
import { fakeRepo } from '../../../../tests/support/temp.mts';
import { HANG_GUARD_MS } from '../../../../tests/support/process.mts';
import { createRuleEngineHandler } from './handler.mts';
import { sessionDir, SESSION_LOST, withSession } from './lib/session.mts';
import type { PluginSet } from './lib/plugin-set.types.mts';
import type { RulePlugin } from '../../api/lib/plugin.types.mts';
import type { Rule } from './lib/rules.types.mts';
import type { UseSession } from './lib/session.types.mts';
import type { EventPayload } from '../../../hook-runtime/api/lib/handler.types.mts';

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

async function setup(plugins: PluginSet, rules: Rule[] = [], useSession?: UseSession) {
  const r = await fakeRepo();
  cleanups.push(r.cleanup);
  const handler = createRuleEngineHandler({
    plugins,
    loadRules: () => ({ rules, errors: [] }),
    ...(useSession === undefined ? {} : { withSession: useSession }),
  });
  const asked: string[] = [];
  const locks: string[] = [];
  const ctx: any = {
    repoRoot: r.dir,
    host: 'claude-code',
    sessionId: 's1',
    agentId: 'main',
    deadline: Date.now() + HANG_GUARD_MS,
    signal: new AbortController().signal,
    stateDir: `${r.dir}/.state/main`,
    // The settings reader knows only these two names until it takes the known stops from the plug-ins.
    config: { stops: ['first-open', 'second-open'] },
    lock: undefined,
    proof: async (name: string) => {
      asked.push(name);
      return null;
    },
    trace: () => {},
    failClosed: () => {},
  };
  const run = (event: Record<string, unknown>) =>
    handler.handle({ host: 'claude-code', ...event } as unknown as EventPayload, ctx) as Promise<any>;
  return { run, asked, locks, dir: r.dir, ctx };
}

const shell = (command: string, type = 'tool.before') => ({
  type,
  tool: { name: 'Bash', kind: 'shell', input: {}, callId: 'c1' },
  command,
  ok: true,
});

test('a gate that denies calls undo on every guard', async () => {
  const log: string[] = [];
  const guard = (name: string): RulePlugin => ({
    guard: {
      undo: async () => {
        log.push(name);
      },
    },
  });
  const rules = [rule({ gates: [gate('git push')] })];
  const s = await setup(set(guard('a'), guard('b')), rules);
  assert.ok((await s.run(shell('git push')))?.deny);
  assert.deepEqual(log, ['a', 'b']);
});

test('a prompt, a turn end and a session start close first, a compaction calls nothing', async () => {
  const log: string[] = [];
  const s = await setup(
    set({
      guard: {
        close: async (_ctx, event) => {
          log.push(event.type);
        },
      },
    }),
  );
  await s.run({ type: 'prompt', prompt: 'hi' });
  await s.run({ type: 'turn.end', background: 0 });
  await s.run({ type: 'session.start' });
  await s.run({ type: 'compact' });
  assert.deepEqual(log, ['prompt', 'turn.end', 'session.start']);
});

test("a plug-in's proof is called once for two rules, with their segments, and never asked of the runtime", async () => {
  const seen: string[][] = [];
  const plugin: RulePlugin = {
    proofs: {
      mine: {
        check: async (_ctx, segments) => {
          seen.push(segments.map((segment) => segment.original.trim()));
          return 'mine: failed';
        },
      },
    },
  };
  const rules = [
    rule({ name: 'a.md', gates: [gate('git push')], requires: ['mine'] }),
    rule({ name: 'b.md', gates: [gate('git commit')], requires: ['mine'] }),
  ];
  const s = await setup(set(plugin), rules);
  const result = await s.run(shell('git commit && git push'));
  assert.match(result.deny, /mine: failed/);
  assert.deepEqual(
    seen,
    [['git push', 'git commit']].map((list) => [list[0], list[1]]),
  );
  assert.deepEqual(s.asked, []);
});

const stopPlugin = (name: string, key = 'k'): RulePlugin => ({
  stops: { [name]: { peek: () => true, next: (_c, _p, _s, seen) => (seen.has(key) ? null : { key, line: name }) } },
});
const ONE = 'first-open';
const TWO = 'second-open';
const stopRules = [ONE, TWO].map((name) => rule({ name: `${name}.md`, stops: [name], body: `${name} body` }));
const turnEnd = { type: 'turn.end', background: 0 };

test('the second stop still blocks when the first has a record, and one release removes both', async () => {
  const s = await setup(set(stopPlugin(ONE), stopPlugin(TWO)), stopRules);
  const first = await s.run(turnEnd);
  assert.equal(first.block, `${ONE}\n\n${ONE} body\n\n${TWO}\n\n${TWO} body`);
  assert.equal(await s.run(turnEnd), null);
  await first.release();
  assert.ok((await s.run(turnEnd))?.block);
});

test('a peek that throws rejects the turn end and a stop no rule lists is not peeked', async () => {
  const thrower: RulePlugin = {
    stops: {
      [ONE]: {
        peek: () => {
          throw new Error('damaged');
        },
        next: () => null,
      },
    },
  };
  const s = await setup(set(thrower), [stopRules[0]!]);
  await assert.rejects(s.run(turnEnd), /damaged/);
  const quiet: RulePlugin = {
    stops: {
      [TWO]: {
        peek: () => {
          throw new Error('peeked');
        },
        next: () => null,
      },
    },
  };
  const unlisted = await setup(set(quiet), [stopRules[0]!]);
  assert.equal(await unlisted.run(turnEnd), null);
});

const counter: RulePlugin<{ n: number }> = {
  session: {
    empty: () => ({ n: 0 }),
    parse: (value: any) => (typeof value?.n === 'number' ? value : null),
    record: (state, event) => (event.command === 'count' ? { n: state.n + 1 } : state),
  },
};

test('a changed slot takes the session lock and no change takes none', async () => {
  let locked = 0;
  const useSession: UseSession = (dir, fn, options) => {
    locked += 1;
    return withSession(dir, fn, options);
  };
  const s = await setup(set(counter), [], useSession);
  await s.run(shell('ls', 'tool.after'));
  assert.equal(locked, 0);
  const dir = sessionDir({ repoRoot: s.dir, host: 'claude-code', sessionId: 's1' });
  await s.run(shell('count', 'tool.after'));
  const { readSession } = await import('./lib/session.mts');
  assert.deepEqual(readSession(dir).state.plugins.t0, { n: 1 });
});

test('a lost session lock rejects a changed slot', async () => {
  const s = await setup(set(counter), []);
  const { holdLock } = await import('./lib/ledger.mts');
  const held = await holdLock(sessionDir({ repoRoot: s.dir, host: 'claude-code', sessionId: 's1' }));
  try {
    await assert.rejects(s.run(shell('count', 'tool.after')), new Error(SESSION_LOST));
  } finally {
    await held.release();
  }
});

// A plug-in damaged while a session is open: on Claude Code every event loads the set again, and no
// session start follows.
test('a plug-in that cannot be loaded is reported once after a command or a prompt, not only at session start', async () => {
  const issues = [{ path: 'broken-plugin', message: 'rules/a.md differs from the lock' }];
  const s = await setup({ plugins: [], issues }, [rule({ gates: [gate('git push')] })]);
  const after = await s.run(shell('git status', 'tool.after'));
  assert.match(after?.context ?? '', /broken-plugin:? rules\/a\.md differs/);
  assert.equal(await s.run(shell('git status', 'tool.after')), null, 'once per context');
  s.ctx.stateDir = `${s.dir}/.state/other`;
  const prompted = await s.run({ type: 'prompt', prompt: 'hi' });
  assert.match(prompted?.context ?? '', /broken-plugin/);
});

test('a denial and a failed command carry the report of a plug-in that cannot be loaded', async () => {
  const issues = [{ path: 'gone-plugin', message: 'gone' }];
  const s = await setup({ plugins: [], issues }, [rule({ gates: [gate('git push')] })]);
  assert.match((await s.run(shell('git push'))).deny, /gone-plugin/);
  s.ctx.stateDir = `${s.dir}/.state/other`;
  const failed = await s.run({ ...shell('git status', 'tool.after'), ok: false });
  assert.match(failed?.context ?? '', /gone-plugin/);
});

// The denial stands on its own: the report must never take it away.
test('a ledger that cannot be read loses no denial when a plug-in is broken', async () => {
  const issues = [{ path: 'gone-plugin', message: 'gone' }];
  const rules = [rule({ protects: ['dist'] })];
  const denying: RulePlugin = { guard: { before: async () => ({ deny: 'guard says no' }) } };
  const s = await setup({ plugins: [], issues }, rules);
  await mkdir(`${s.ctx.stateDir}/ledger.json`, { recursive: true });
  const edit = { type: 'tool.before', tool: { name: 'Edit', kind: 'edit', input: {}, callId: 'c2' } };
  assert.match((await s.run({ ...edit, files: ['dist/a.js'] })).deny, /dist\/a\.js/);
  const guarded = await setup({ ...set(denying), issues }, rules);
  await mkdir(`${guarded.ctx.stateDir}/ledger.json`, { recursive: true });
  assert.equal((await guarded.run(shell('git push'))).deny, 'guard says no');
});

test('the denial of an edit of a protected path reads no ledger for the report', async () => {
  const issues = [{ path: 'gone-plugin', message: 'gone' }];
  const s = await setup({ plugins: [], issues }, [rule({ protects: ['dist'] })]);
  const edit = { type: 'tool.before', tool: { name: 'Edit', kind: 'edit', input: {}, callId: 'c2' } };
  assert.doesNotMatch((await s.run({ ...edit, files: ['dist/a.js'] })).deny, /gone-plugin/);
});
