// OpenCode adapter (design D3 event mapping, child lifecycle, superseded results, notice channels;
// D5 turn-end queue): a fake plugin ctx that records calls and replays the recorded fixtures.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { fakeOpencodeServer } from '../../support/opencode.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../support/temp.mts';
import { HANG_GUARD_MS, until, guardDeadlines } from '../../support/process.mts';
import { stretchChildTimeouts } from '../../support/test-clock.mts';
import ruleEngine from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { installTool } from '../../../modules/hook-runtime/api/lib/install.mts';
import { sessionStateDir } from '../../../modules/hook-runtime/api/lib/state.mts';
import {
  createOpencodePlugin,
  DISPOSE_MS,
  eventDeadlines,
  toToolEvent,
} from '../../../modules/hook-runtime/src/hook-runtime/lib/opencode-adapter.mts';
import { createRuntime, loadHandlers } from '../../../modules/hook-runtime/src/hook-runtime/lib/runtime.mts';

// This file runs shipped code itself: load must not cut off the 2 s repo-root lookup.
stretchChildTimeouts();

const FIXTURES = join(import.meta.dirname, '..', '..', 'support', 'fixtures', 'opencode');
const fx = (name: any, root: any) =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8').replaceAll('/REPO', root));

const ROOT = 'ses_dedff3bd3ffe5JNm4SZRSafWUU'; // execute.* fixtures of the first run
const ROOT2 = 'ses_dedfe7299ffexvwC0QDPgTiOoW'; // parent of CHILD
const CHILD = 'ses_dedfe4625ffe7X3k5Q6cF7eOyd';
const SESSIONS = { [ROOT]: { id: ROOT }, [ROOT2]: { id: ROOT2 }, [CHILD]: { id: CHILD, parentID: ROOT2 } };

const sleep = (ms: any) => new Promise((r) => setTimeout(r, ms));
// The losing side of a race that a hook must win. Unreferenced, so a won race does not keep the file alive.
const hung = () => new Promise<string>((r) => setTimeout(r, HANG_GUARD_MS, 'hung').unref());
const cleanups: any = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo() {
  const r = await tempRepo();
  cleanups.push(r.cleanup);
  return r;
}

// The adapter's default runtime, with the hang guard as the workers' load budget.
async function installedRuntime({ repoRoot, host }: any) {
  const { handlers, problems } = await loadHandlers(repoRoot, { loadBudgetMs: HANG_GUARD_MS });
  return { ...createRuntime({ repoRoot, host, handlers }), problems };
}

// A plugin over in-process handler objects (the real createRuntime), or over installed handlers.
/** @param {{ dir?: string | null, server?: ReturnType<typeof fakeOpencodeServer>, get?: Function, worktree?: string, handlers?: object[], sessions?: Record<string, unknown>, synthetic?: Function, factory?: Function, adapter?: object, clock?: { setTimer: Function, clearTimer: Function }, now?: Function, runtimeClock?: { now: Function, setTimer: Function, clearTimer: Function } }} [opts] */
async function plugin({
  dir,
  server,
  get,
  worktree,
  handlers,
  sessions,
  synthetic,
  factory,
  adapter,
  clock,
  now,
  runtimeClock,
}: any = {}) {
  if (dir === undefined) dir = (await repo()).dir;
  server ??= fakeOpencodeServer({ sessions: sessions ?? SESSIONS, synthetic });
  const f = server.ctx(dir, { get, worktree });
  const runtimeFactory =
    factory ??
    (handlers
      ? async ({ repoRoot, host }: any) => createRuntime({ repoRoot, host, handlers, ...runtimeClock })
      : installedRuntime);
  const p = createOpencodePlugin({
    runtimeFactory,
    adapter,
    setTimer: clock?.setTimer,
    clearTimer: clock?.clearTimer,
    now,
  });
  assert.equal(p.id, 'agent-harness-hook-runtime');
  const dispose = await p.setup(f.ctx);
  let disposed = false;
  const once = async () => {
    if (!disposed) {
      disposed = true;
      await dispose();
    }
  };
  cleanups.push(once);
  return { ...f, dir, dispose: once, emit: server.emit, server };
}

// Timers for createOpencodePlugin: the 2000 ms session lookup budget is held until `fire()`; every
// other delay is a real timer. A cleared held timer leaves the list, so a settled lookup never fires.
function lookupClock() {
  const held = new Set<{ fn: () => void }>();
  const setTimer = (fn: any, ms: any) => {
    if (ms !== 2000) return setTimeout(fn, ms);
    const timer = { fn };
    held.add(timer);
    return timer;
  };
  const clearTimer = (timer: any) => {
    if (!held.delete(timer)) clearTimeout(timer);
  };
  const fire = () => {
    const timers = [...held];
    held.clear();
    for (const { fn } of timers) fn();
  };
  return { setTimer, clearTimer, fire };
}

// ---- lookup clock -------------------------------------------------------------------------------

test('lookupClock holds the 2000 ms lookup budget until fire and drops a cleared timer', async () => {
  const clock = lookupClock();
  const fired: any = [];
  const cleared = clock.setTimer(() => fired.push('cleared'), 2000);
  clock.setTimer(() => fired.push('held'), 2000);
  clock.clearTimer(cleared);
  clock.fire();
  assert.deepEqual(fired, ['held'], 'fire runs the held timers, not the cleared one');

  const p = await plugin({ clock, get: () => new Promise(() => {}) });
  const prompt = p.hooks['session.prompt']({ sessionID: ROOT, prompt: { text: 'x' } });
  await until(() => p.calls.get.includes(ROOT), 1000, 'the lookup');
  assert.equal(await Promise.race([prompt.then(() => 'done'), sleep(50).then(() => 'held')]), 'held');
  clock.fire();
  await prompt;
});

const contextInput = (sessionID: any) => ({ sessionID, system: [{ type: 'text', text: 'base' }], messages: [] });
const systemTexts = (input: any) => input.system.slice(1).map((s: any) => s.text);
const turn = (emit: any, sid: any) => {
  emit('session.execution.started', sid);
  emit('session.execution.succeeded', sid);
};

/** @param {string[]} events @param {(e: any, c: any, seen: any[]) => unknown} [fn] */
function recorder(events: any, fn: any = () => null) {
  const seen: any = [];
  return {
    seen,
    handler: {
      name: 'rec',
      events,
      handle: (e: any, c: any) => {
        seen.push({
          e,
          agentId: c.agentId,
          sessionId: c.sessionId,
          receivedAt: c.receivedAt,
          hostCreatedAt: c.hostCreatedAt,
        });
        return fn(e, c, seen);
      },
    },
  };
}

async function installHandler(dir: any, source: any, name = 'test-handler') {
  const src = join(dir, '.git', `src-${name}`);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name, version: '0.1.0', handler: true }));
  writeFileSync(join(src, 'handler.mjs'), source);
  assert.equal(installTool({ sourceDir: src, repoRoot: dir }).code, 0);
  guardDeadlines(dir);
}

// ---- deadlines ----------------------------------------------------------------------------------

test('eventDeadlines takes the largest declared budget, else 5000, plus 6000 for cleanup', () => {
  const hs: any = [
    { name: 'a', events: ['turn.end'], timeouts: { 'turn.end': 9000 } },
    { name: 'b', events: ['turn.end', 'tool.before'] },
    { name: 'c', events: ['tool.after'], timeouts: { 'tool.after': 20000 } },
  ];
  assert.deepEqual(eventDeadlines(hs, 'turn.end', 1000), { workDeadline: 10000, hostDeadline: 16000 });
  assert.deepEqual(eventDeadlines(hs, { type: 'tool.before' }, 0), { workDeadline: 5000, hostDeadline: 11000 });
  assert.deepEqual(eventDeadlines(hs, 'tool.before', 0, { 'tool.before': 7000 }), {
    workDeadline: 7000,
    hostDeadline: 13000,
  });
  assert.deepEqual(eventDeadlines([], 'prompt', 0), { workDeadline: 5000, hostDeadline: 11000 });
});

// ---- tool hooks ---------------------------------------------------------------------------------

test('execute.before denies by throwing an Error with the text', async () => {
  const { handler } = recorder(['tool.before'], (e: any) =>
    e.command?.includes('HARNESS_DENY') ? { deny: `no ${e.tool.kind}` } : null,
  );
  const p = await plugin({ handlers: [handler] });
  await assert.rejects(
    p.hooks['execute.before'](fx('execute.before-shell', p.dir)),
    (err) => err instanceof Error && err.message === 'no shell',
  );
  await p.hooks['execute.before'](fx('execute.before-read', p.dir));
});

test('a deny stops a Code Mode call', async () => {
  const { handler } = recorder(['tool.before'], (e: any) => (e.tool.name === 'execute' ? { deny: 'no script' } : null));
  const p = await plugin({ handlers: [handler] });
  const call = { sessionID: ROOT, tool: 'execute', id: 'c1', input: { code: 'return 1' } };
  await assert.rejects(p.hooks['execute.before'](call), (err) => err instanceof Error && err.message === 'no script');
});

test('execute.after appends context to result.content only', async () => {
  const { handler, seen } = recorder(['tool.after'], (e: any) => ({ context: `after ${e.tool.kind} ${e.command}` }));
  const p = await plugin({ handlers: [handler] });
  const input = fx('execute.after-shell-completed', p.dir);
  const original = structuredClone(input);
  await p.hooks['execute.after'](input);
  assert.deepEqual(input.result.content, [...original.result.content, { type: 'text', text: 'after shell echo hi' }]);
  assert.deepEqual(input.result.output, original.result.output);
  assert.deepEqual(input.result.metadata, original.result.metadata);
  assert.deepEqual(seen[0].e.tool, { name: 'shell', kind: 'shell', input: original.input, callId: original.id });
});

test('execute.after on an error status delivers nothing and reports it', async () => {
  const { handler } = recorder(['tool.after'], () => ({ context: 'secret context' }));
  const p = await plugin({ handlers: [handler] });
  const input = fx('execute.after-read-error-child', p.dir);
  const original = structuredClone(input);
  await p.hooks['execute.after'](input);
  assert.deepEqual(input, original);
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  const texts = systemTexts(ctxIn);
  assert.equal(texts.length, 1);
  assert.match(texts[0], /not delivered/);
  assert.doesNotMatch(texts[0], /secret context/);
});

test('a handler that throws on execute.after with status error: the notice goes to system at the next context call', async () => {
  const handler = {
    name: 'thrower',
    events: ['tool.after'],
    manual: 'Check by hand.',
    handle: () => {
      throw new Error('boom');
    },
  };
  const p = await plugin({ handlers: [handler] });
  await p.hooks['execute.after'](fx('execute.after-read-error-child', p.dir));
  const other = contextInput(ROOT);
  await p.hooks['session.context'](other);
  assert.deepEqual(systemTexts(other), [], 'another session gets nothing');
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), ['hook thrower failed on tool.after: boom. Check by hand.']);
  const again = contextInput(CHILD);
  await p.hooks['session.context'](again);
  assert.deepEqual(systemTexts(again), [], 'delivered once');
});

test('patch files come from the patch text before the call and from metadata after it, edit and write files from input', async () => {
  const { handler, seen } = recorder(['tool.after', 'tool.before']);
  const p = await plugin({ handlers: [handler] });
  await p.hooks['execute.after'](fx('execute.after-patch-completed', p.dir));
  assert.equal(seen[0].e.tool.kind, 'edit');
  assert.deepEqual(seen[0].e.files, ['README.md']);
  await p.hooks['execute.after'](fx('execute.after-patch-tick', p.dir));
  assert.deepEqual(seen[1].e.files, ['openspec/changes/x/tasks.md']);
  await p.hooks['execute.before'](fx('execute.before-patch', p.dir));
  assert.deepEqual(seen[2].e.files, ['README.md']);
  const base = {
    codemode: false,
    sessionID: ROOT,
    agent: 'build',
    messageID: 'm',
    status: 'completed',
    result: { content: [] },
  };
  await p.hooks['execute.after']({ ...base, tool: 'edit', id: 'c1', input: { filePath: join(p.dir, 'src', 'a.js') } });
  await p.hooks['execute.after']({ ...base, tool: 'write', id: 'c2', input: { filePath: '/elsewhere/b.js' } });
  assert.deepEqual(seen[3].e.files, ['src/a.js']);
  assert.equal(seen[3].e.tool.callId, 'c1');
  assert.deepEqual(seen[4].e.files, [], 'a path outside the repo is dropped');
  await p.hooks['execute.after'](fx('execute.after-read-completed', p.dir));
  assert.equal(seen[5].e.tool.kind, 'read');
  assert.equal(seen[5].e.files, undefined);
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  assert.equal(seen[6].e.tool.kind, 'other');
  // OpenCode 2.7.0's native `write` and `edit` name the file `path`, relative to the session directory.
  await p.hooks['execute.after']({ ...base, tool: 'write', id: 'c3', input: { path: 'src/c.ts', content: 'x' } });
  await p.hooks['execute.after']({
    ...base,
    tool: 'edit',
    id: 'c4',
    input: { path: join(p.dir, 'src', 'd.ts'), oldString: 'a', newString: 'b' },
  });
  await p.hooks['execute.before']({ ...base, tool: 'edit', id: 'c5', input: { path: '../outside.ts' } });
  assert.deepEqual(seen[7].e.files, ['src/c.ts']);
  assert.deepEqual(seen[8].e.files, ['src/d.ts']);
  assert.deepEqual(seen[9].e.files, [], 'a path outside the repo is dropped');
});

test('a tool hook receives its entry time, earlier than the dispatch start', async () => {
  const r = await repo();
  const S = 'ses_entrytime000000000000000001';
  const BASE = Date.now();
  let offset = 0;
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  const seen: any[] = [];
  const handler = {
    name: 'entry',
    events: ['tool.before'],
    handle: (_e: any, c: any) => {
      seen.push({ receivedAt: c.receivedAt });
      return null;
    },
  };
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    now: () => BASE + offset,
    get: (id: any) => gate.then(() => ({ id, location: { directory: r.dir } })),
  });
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(S), 2000, 'the slow lookup');
  offset = 500; // dispatch.begin is still awaiting the lookup
  release();
  await call;
  assert.equal(seen[0].receivedAt, BASE, "the hook's entry time is recorded before the gate");
});

test('a child session gets the child id as agentId', async () => {
  const { handler, seen } = recorder(['tool.before']);
  const p = await plugin({ handlers: [handler] });
  await p.hooks['execute.before'](fx('execute.before-shell-child', p.dir));
  await p.hooks['execute.before'](fx('execute.before-shell', p.dir));
  assert.deepEqual(
    seen.map((s: any) => [s.sessionId, s.agentId]),
    [
      [ROOT2, CHILD],
      [ROOT, 'main'],
    ],
  );
});

test('a failed session lookup makes the session root', async () => {
  const { handler, seen } = recorder(['tool.before']);
  const p = await plugin({ handlers: [handler], sessions: {} });
  await p.hooks['execute.before'](fx('execute.before-shell-child', p.dir));
  assert.deepEqual([seen[0].sessionId, seen[0].agentId], [CHILD, 'main']);
});

test('a parent cycle makes the session root', async () => {
  const { handler, seen } = recorder(['tool.before']);
  const sessions = { [CHILD]: { id: CHILD, parentID: ROOT2 }, [ROOT2]: { id: ROOT2, parentID: CHILD } };
  const p = await plugin({ handlers: [handler], sessions });
  await p.hooks['execute.before'](fx('execute.before-shell-child', p.dir));
  assert.deepEqual([seen[0].sessionId, seen[0].agentId], [CHILD, 'main']);
});

test('session.start is dispatched for the first event of a session, before the prompt', async () => {
  const { handler, seen } = recorder(['session.start', 'prompt'], (e: any) =>
    e.type === 'session.start' ? { context: 'start rule' } : { context: 'prompt rule' },
  );
  const p = await plugin({ handlers: [handler] });
  await p.hooks['session.prompt'](fx('session.prompt', p.dir));
  assert.deepEqual(
    seen.map((s: any) => [s.e.type, s.e.afterCompact]),
    [
      ['session.start', false],
      ['prompt', undefined],
    ],
  );
  assert.equal(seen[1].e.prompt, fx('session.prompt', p.dir).prompt.text);
  const ctxIn = contextInput(ROOT);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), ['start rule', 'prompt rule']);
  await p.hooks['session.prompt'](fx('session.prompt', p.dir));
  assert.equal(seen.filter((s: any) => s.e.type === 'session.start').length, 1, 'only for the first event');
});

test('a throwing handler never throws out of a hook', async () => {
  const handler = {
    name: 'thrower',
    events: ['tool.before', 'tool.after', 'prompt', 'session.start', 'turn.end', 'compact'],
    handle: () => {
      throw new Error('boom');
    },
  };
  const p = await plugin({ handlers: [handler] });
  await p.hooks['execute.before'](fx('execute.before-shell', p.dir));
  const after = fx('execute.after-shell-completed', p.dir);
  await p.hooks['execute.after'](after);
  assert.match(after.result.content.at(-1).text, /hook thrower failed on tool\.after: boom/);
  await p.hooks['session.prompt'](fx('session.prompt', p.dir));
  await p.hooks['session.context'](contextInput(ROOT));
  turn(p.emit, ROOT);
  p.emit('session.compaction.started', ROOT);
  await until(() => p.calls.synthetic.length === 1, 4000, 'turn-end notice');
  assert.equal(p.calls.synthetic[0].resume, false);
  assert.match(p.calls.synthetic[0].text, /hook thrower failed on turn\.end: boom/);
});

test('a broken runtime never throws out of a hook', async () => {
  const factory = async () => ({
    handlers: [],
    problems: [],
    dispatch: async () => {
      throw new Error('broken');
    },
  });
  const p = await plugin({ factory });
  await p.hooks['execute.before'](fx('execute.before-shell', p.dir));
  await p.hooks['execute.after'](fx('execute.after-shell-completed', p.dir));
  await p.hooks['session.prompt'](fx('session.prompt', p.dir));
  await p.hooks['session.context'](contextInput(ROOT));
});

// ---- compaction ---------------------------------------------------------------------------------

const redeliver = () =>
  recorder(['session.start', 'compact'], (e: any) =>
    e.type === 'session.start' && e.afterCompact ? { context: 'rule' } : null,
  );

test('compaction.started dispatches compact', async () => {
  const { handler, seen } = redeliver();
  const p = await plugin({ handlers: [handler] });
  p.emit('session.compaction.started', ROOT2);
  await until(() => seen.some((s: any) => s.e.type === 'compact'), 2000, 'compact');
});

test('compaction.ended then context pushes onto system once', async () => {
  const { handler, seen } = redeliver();
  const p = await plugin({ handlers: [handler] });
  await p.hooks['session.context'](contextInput(ROOT2));
  p.emit('session.compaction.ended', ROOT2);
  const mark = join(
    sessionStateDir({ repoRoot: p.dir, tool: 'hook-runtime', host: 'opencode', sessionId: ROOT2, agentId: 'main' }),
    'compacted',
  );
  await until(() => existsSync(mark), 2000, 'compaction mark');
  const first = contextInput(ROOT2);
  await p.hooks['session.context'](first);
  assert.deepEqual(systemTexts(first), ['rule']);
  assert.equal(existsSync(mark), false, 'the mark is cleared');
  const second = contextInput(ROOT2);
  await p.hooks['session.context'](second);
  assert.deepEqual(systemTexts(second), []);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'session.start').map((s: any) => s.e.afterCompact),
    [false, true],
  );
});

test('the compaction mark survives a new plugin instance', async () => {
  const r = await repo();
  const one = await plugin({ dir: r.dir, handlers: [redeliver().handler] });
  one.emit('session.compaction.ended', CHILD);
  const mark = join(
    sessionStateDir({ repoRoot: r.dir, tool: 'hook-runtime', host: 'opencode', sessionId: ROOT2, agentId: CHILD }),
    'compacted',
  );
  await until(() => existsSync(mark), 2000, 'compaction mark');
  await one.dispose();
  const two = await plugin({ dir: r.dir, handlers: [redeliver().handler] });
  const ctxIn = contextInput(CHILD);
  await two.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), ['rule']);
});

test('compaction then prompt re-delivers context', async () => {
  const { handler } = redeliver();
  const p = await plugin({ handlers: [handler] });
  await p.hooks['session.prompt']({ ...fx('session.prompt', p.dir), sessionID: ROOT2 });
  p.emit('session.compaction.ended', ROOT2);
  await sleep(50);
  await p.hooks['session.prompt']({ ...fx('session.prompt', p.dir), sessionID: ROOT2 });
  const ctxIn = contextInput(ROOT2);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), ['rule']);
});

// ---- child lifecycle ----------------------------------------------------------------------------

function backgrounds(seen: any, agentId = 'main') {
  return seen.filter((s: any) => s.e.type === 'turn.end' && s.agentId === agentId).map((s: any) => s.e.background);
}

test('a subagent launch result makes the child running and its execution.succeeded makes it idle', async () => {
  const { handler, seen } = recorder(['turn.end']);
  const p = await plugin({ handlers: [handler] });
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  turn(p.emit, ROOT2);
  await until(() => backgrounds(seen).length === 1, 2000, 'first root turn end');
  turn(p.emit, CHILD);
  await until(() => backgrounds(seen, CHILD).length === 1, 2000, 'child turn end');
  turn(p.emit, ROOT2);
  await until(() => backgrounds(seen).length === 2, 2000, 'second root turn end');
  assert.deepEqual(backgrounds(seen), [1, 0]);
  assert.deepEqual(backgrounds(seen, CHILD), [0]);
  assert.equal(seen.find((s: any) => s.agentId === CHILD).sessionId, ROOT2);
});

test('a fast child whose succeeded arrives before its launch result counts idle', async () => {
  const { handler, seen } = recorder(['turn.end']);
  const p = await plugin({ handlers: [handler] });
  turn(p.emit, CHILD);
  await until(() => backgrounds(seen, CHILD).length === 1, 2000, 'child turn end');
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  turn(p.emit, ROOT2);
  await until(() => backgrounds(seen).length === 1, 2000, 'root turn end');
  assert.deepEqual(backgrounds(seen), [0]);
});

test('a child resumed by a block counts running again (recorded child lifecycle)', async () => {
  const { handler, seen } = recorder(['turn.end', 'prompt']);
  const lines = readFileSync(join(FIXTURES, 'child-lifecycle.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const sessions: any = {};
  for (const { v } of lines) if (v.id) sessions[v.id] = v.parent ? { id: v.id, parentID: v.parent } : { id: v.id };
  const p = await plugin({ handlers: [handler], sessions });
  const root = lines.find((l) => l.v.parent === null).v.id;
  for (const { kind, v } of lines) {
    if (kind === 'prompt') await p.hooks['session.prompt']({ sessionID: v.sessionID, prompt: { text: v.text } });
    else if (kind === 'session.created') p.emit(kind, v.id, { parentID: v.parent });
    else if (kind.startsWith('session.')) p.emit(kind, v.id);
    await sleep(15);
  }
  await until(() => seen.filter((s: any) => s.e.type === 'turn.end').length === 5, 3000, 'five turn ends');
  assert.ok(seen.filter((s: any) => s.e.type === 'turn.end').every((s: any) => s.sessionId === root));
  assert.deepEqual(backgrounds(seen), [1, 1, 0]);
  assert.equal(backgrounds(seen, lines.find((l) => l.v.parent).v.id).length, 2);
});

// ---- turn ends ----------------------------------------------------------------------------------

test('turn end sends a synthetic resume for a block, and ack follows the synthetic', async () => {
  const order: any = [];
  const handler = {
    name: 'b',
    events: ['turn.end'],
    handle: () => ({ block: 'fix it', ack: () => order.push('ack'), release: () => order.push('release') }),
  };
  const p = await plugin({
    handlers: [handler],
    synthetic: async () => {
      await sleep(50);
      order.push('synthetic');
    },
  });
  turn(p.emit, ROOT);
  await until(() => order.includes('ack'), 2000, 'ack');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'fix it', resume: true }]);
  assert.deepEqual(order, ['synthetic', 'ack']);
});

test('a turn-end notice is a synthetic message that does not resume', async () => {
  const handler = { name: 'n', events: ['turn.end'], handle: () => ({ context: 'fyi' }) };
  const p = await plugin({ handlers: [handler] });
  turn(p.emit, ROOT);
  await until(() => p.calls.synthetic.length === 1, 2000, 'notice');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'fyi', resume: false }]);
});

test('a rejected synthetic calls release, not ack', async () => {
  const order: any = [];
  const handler = {
    name: 'b',
    events: ['turn.end'],
    handle: () => ({ block: 'fix it', ack: () => order.push('ack'), release: () => order.push('release') }),
  };
  const p = await plugin({
    handlers: [handler],
    synthetic: async () => {
      throw new Error('rejected');
    },
  });
  turn(p.emit, ROOT);
  await until(() => order.length === 1, 2000, 'release');
  assert.deepEqual(order, ['release']);
});

// Turn-end handler whose n-th call (1-based) answers make(n). A call whose n is in `hold` waits
// until the test calls `release(n)`, so a run is still in flight exactly as long as a test needs.
// `clock` is a fakeClock that drives both the adapter and the runtime (see scriptedPlugin): time
// moves only on `clock.advance(ms)`, so every budget and deadline these tests compare is exact and
// no timer runs on the wall clock.
// `log` records each call's start and end in order.
// `make` may return `stale` too: the handler returns `out` unchanged, so the adapter sees it.
function scripted({
  hold = [],
  make = () => null,
  budget,
}: {
  hold?: number[];
  make?: (n: number) => any;
  budget?: number;
} = {}) {
  const clock = fakeClock();
  const now = clock.now;
  const gates = new Map<number, any>();
  const gate = (n: any) => {
    if (!gates.has(n)) {
      let open: any;
      const wait = new Promise((r) => (open = r));
      gates.set(n, { wait, open });
    }
    return gates.get(n);
  };
  const calls: any = [];
  const log: any = [];
  const acks: any = [];
  const releases: any = [];
  const handler = {
    name: 'gate',
    events: ['turn.end'],
    timeouts: budget ? { 'turn.end': budget } : undefined,
    async handle(e: any, c: any) {
      const n = calls.length + 1;
      const rec: any = {
        n,
        room: c.deadline - now(),
        background: e.background,
        receivedAt: c.receivedAt,
        hostCreatedAt: c.hostCreatedAt,
      };
      calls.push(rec);
      log.push(`start ${n}`);
      if (hold.includes(n)) await gate(n).wait;
      rec.left = c.deadline - now();
      rec.end = true;
      log.push(`end ${n}`);
      const out = make(n);
      if (out?.block) Object.assign(out, { ack: () => acks.push(n), release: () => releases.push(n) });
      return out;
    },
  };
  return {
    handler,
    calls,
    log,
    acks,
    releases,
    clock,
    release: (n: any) => gate(n).open(),
  };
}

// A plugin over a scripted handler: the adapter and the runtime both run on the scripted clock.
const scriptedPlugin = (s: any) =>
  plugin({ handlers: [s.handler], now: s.clock.now, clock: s.clock.timers, runtimeClock: s.clock.timers });

// Every event emitted so far has been applied by the plugin, so its turn ends are queued.
const applied = (p: any) => until(() => p.server.applied(), 2000, 'events applied');

test("turn ends B and C during A's run both run after A, in order", async () => {
  const s = scripted({ hold: [1] });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  turn(p.emit, ROOT);
  turn(p.emit, ROOT);
  await applied(p);
  s.release(1);
  await until(() => s.calls.length === 3 && s.calls[2].end, 3000, 'three runs');
  assert.deepEqual(s.log, ['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
});

test('only the latest current result is delivered', async () => {
  const s = scripted({ hold: [1], make: (n: any) => ({ block: `block ${n}` }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  turn(p.emit, ROOT);
  turn(p.emit, ROOT);
  await applied(p);
  s.release(1);
  await until(() => s.acks.length === 1, 3000, 'ack of C');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'block 3', resume: true }]);
  assert.deepEqual(s.releases, [1, 2]);
  assert.deepEqual(s.acks, [3]);
});

test("turn B fixes the tree while A's slow run fails: A's block is released, not delivered, and B passes", async () => {
  const s = scripted({ hold: [1], make: (n: any) => (n === 1 ? { block: 'A failed' } : null) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  turn(p.emit, ROOT);
  await applied(p);
  s.release(1);
  // A's result is settled (released or delivered) before B's run starts, and B returns nothing.
  await until(() => s.calls.length === 2 && s.calls[1].end, 3000, 'B ran');
  assert.deepEqual(p.calls.synthetic, []);
  assert.deepEqual(s.releases, [1]);
  assert.deepEqual(s.acks, []);
});

test("C starts but has not ended when B's run settles: only B's stale notice is sent and both are released", async () => {
  const s = scripted({ hold: [1], make: (n: any) => ({ block: `block ${n}`, stale: `stale ${n}` }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  turn(p.emit, ROOT);
  p.emit('session.execution.started', ROOT); // C starts, no end yet
  await applied(p);
  s.release(1);
  // A stale notice is sent before its release, and no turn end is left queued after B.
  await until(() => s.releases.length === 2, 3000, 'two releases');
  assert.deepEqual(s.releases, [1, 2]);
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'stale 2', resume: false }]);
  assert.equal(s.calls.length, 2);
});

test('a superseded result with no later turn end is shown as a stale notice', async () => {
  const s = scripted({ hold: [1], make: () => ({ block: 'A', stale: 'stale A' }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  p.emit('session.execution.started', ROOT); // a newer turn starts, no end yet
  await applied(p);
  s.release(1);
  await until(() => s.releases.length === 1, 3000, 'release of A');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'stale A', resume: false }]);
  assert.deepEqual(s.releases, [1]);
  assert.deepEqual(s.acks, []);
});

test('a superseded result with a queued turn end is dropped even with stale', async () => {
  const s = scripted({ hold: [1], make: (n: any) => ({ block: `block ${n}`, stale: `stale ${n}` }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  turn(p.emit, ROOT); // B is queued while A runs
  await applied(p);
  s.release(1);
  await until(() => s.acks.length === 1, 3000, 'ack of B');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'block 2', resume: true }]);
  assert.deepEqual(s.releases, [1]);
});

test('a superseded result without stale sends nothing', async () => {
  const s = scripted({ hold: [1], make: () => ({ block: 'A' }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'A started');
  p.emit('session.execution.started', ROOT); // a newer turn starts, no end yet
  await applied(p);
  s.release(1);
  // A notice would be sent before the release, and nothing else is queued.
  await until(() => s.releases.length === 1, 3000, 'release of A');
  assert.deepEqual(p.calls.synthetic, []);
  assert.deepEqual(s.releases, [1]);
});

test('a backlog of three turn ends behind a run that used almost all its budget: all three run', async () => {
  // No timer runs on the wall clock, so these are exact: run 1 uses 800 of its 1000 ms.
  const s = scripted({ budget: 1000, hold: [1], make: (n: any) => ({ context: `run ${n}` }) });
  const p = await scriptedPlugin(s);
  turn(p.emit, ROOT);
  await until(() => s.calls.length === 1, 2000, 'first run started');
  turn(p.emit, ROOT);
  turn(p.emit, ROOT);
  turn(p.emit, ROOT);
  await applied(p);
  await s.clock.advance(800);
  s.release(1);
  await until(() => p.calls.synthetic.length === 1, 4000, 'last result');
  // Each backlog run gets a fresh 1000 ms from dequeue; a budget counted from receipt would leave
  // run 2 only the 200 ms run 1 left over.
  assert.deepEqual(
    s.calls.map((c: any) => [c.n, c.room, c.left]),
    [
      [1, 1000, 200],
      [2, 1000, 1000],
      [3, 1000, 1000],
      [4, 1000, 1000],
    ],
  );
  // No run timed out: a timeout notice would be part of the delivered text.
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'run 4', resume: false }]);
});

// ---- trigger time (design D6) -------------------------------------------------------------------

test('a queued turn end keeps its completion time', async () => {
  const s = scripted({ hold: [1], make: (n: any) => ({ context: `run ${n}` }) });
  const p = await scriptedPlugin(s);
  const T1 = 1_700_000_000_000;
  p.emit('session.execution.started', ROOT);
  const arrival1 = s.clock.now();
  p.emit('session.execution.succeeded', ROOT, undefined, T1);
  await until(() => s.calls.length === 1, 2000, 'the first run');
  const T2 = 1_700_000_500_000;
  const arrival2 = s.clock.now();
  p.emit('session.execution.succeeded', ROOT, undefined, T2);
  await applied(p);
  await s.clock.advance(700); // the queued completion is delivered later than it arrived
  s.release(1);
  await until(() => s.calls.length === 2 && s.calls[1].end, 3000, 'the second run');
  assert.deepEqual(
    s.calls.map((c: any) => [c.receivedAt, c.hostCreatedAt]),
    [
      [arrival1, T1],
      [arrival2, T2],
    ],
    'the queued turn end keeps the receipt and completion times of its arrival',
  );
  p.emit('session.execution.succeeded', ROOT, undefined, null);
  await applied(p);
  await until(() => s.calls.length === 3 && s.calls[2].end, 3000, 'the third run');
  assert.equal(s.calls[2].hostCreatedAt, undefined, 'no created value means no host time');
});

test('a slow first run does not change a queued turn end completion time', async () => {
  const s = scripted({ hold: [1] });
  const p = await scriptedPlugin(s);
  p.emit('session.execution.started', ROOT);
  p.emit('session.execution.succeeded', ROOT, undefined, 111);
  await until(() => s.calls.length === 1, 2000, 'the first run');
  const arrival = s.clock.now();
  p.emit('session.execution.succeeded', ROOT, undefined, 222);
  await applied(p);
  await s.clock.advance(400); // time passes while the first run is still held
  const releasedAt = s.clock.now();
  s.release(1);
  await until(() => s.calls.length === 2 && s.calls[1].end, 3000, 'the second run');
  assert.equal(s.calls[1].hostCreatedAt, 222);
  assert.equal(s.calls[1].receivedAt, arrival, 'the receipt time is recorded at arrival');
  assert.ok(s.calls[1].receivedAt < releasedAt, 'not read when the queued run was dequeued');
});

// ---- real workers -------------------------------------------------------------------------------

test('a worker handler that runs while(true){} during execute.before: the command still runs', async () => {
  const r = await repo();
  await installHandler(
    r.dir,
    "export default { name: 'spin', events: ['tool.before'], timeouts: { 'tool.before': 300 },\n" +
      '  handle() { while (true) {} } };\n',
  );
  const p = await plugin({ dir: r.dir });
  await p.hooks['execute.before'](fx('execute.before-shell', r.dir));
  const ctxIn = contextInput(ROOT);
  await p.hooks['session.context'](ctxIn);
  const texts = systemTexts(ctxIn);
  assert.equal(texts.length, 1);
  assert.match(texts[0], /^hook spin failed on tool\.before: timed out after \d+ ms\. Do this step by hand\.$/);
});

test('two events for one handler run in separate workers, and a tool.before timeout does not end the turn-end run', async () => {
  const r = await repo();
  await installHandler(
    r.dir,
    "export default { name: 'two', events: ['tool.before', 'turn.end'], timeouts: { 'tool.before': 200 },\n" +
      "  async handle(e) { if (e.type === 'tool.before') { while (true) {} }\n" +
      "    await new Promise((res) => setTimeout(res, 1000)); return { block: 'still here' }; } };\n",
  );
  const p = await plugin({ dir: r.dir });
  await p.hooks['session.context'](contextInput(ROOT)); // session.start first
  turn(p.emit, ROOT);
  await sleep(150);
  await p.hooks['execute.before'](fx('execute.before-shell', r.dir));
  await until(() => p.calls.synthetic.length === 1, 5000, 'turn-end block');
  assert.deepEqual(p.calls.synthetic, [{ sessionID: ROOT, text: 'still here', resume: true }]);
});

function _groupAlive(pgid: any) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    return (err as any).code === 'EPERM';
  }
}

test('dispose resolves after the dispose bound is advanced, not before', async () => {
  const factory = async () => ({
    problems: [],
    dispatch: async () => ({ notices: [] }),
    handlers: [{ name: 'stuck', events: [], close: () => new Promise(() => {}) }],
  });
  const clock = fakeClock(Date.now());
  const p = await plugin({ factory, clock: clock.timers, now: clock.now });
  let settled = false;
  const disposing = p.dispose();
  disposing.then(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  await clock.advance(DISPOSE_MS - 1);
  assert.equal(settled, false, 'dispose was still bounded by its close window');
  await clock.advance(1);
  await disposing;
  assert.equal(settled, true, 'dispose resolved once the bound passed');
});

test('after dispose the hooks pass through and turn ends are not run', async () => {
  const { handler, seen } = recorder(['tool.before', 'turn.end'], () => ({ deny: 'no' }));
  const p = await plugin({ handlers: [handler] });
  await p.dispose();
  await p.hooks['execute.before'](fx('execute.before-shell', p.dir));
  turn(p.emit, ROOT);
  await sleep(50);
  assert.equal(seen.length, 0);
});

// ---- skill fields and tool outcome (design D1) --------------------------------------------------

test('a skill call takes its name from the tool arguments, never from the call id', () => {
  const call = (input: any, id = 'call_1') => toToolEvent('tool.before', { tool: 'skill', id, input }, '/repo');
  const byId = call({ id: 'a' });
  assert.equal(byId.tool!.kind, 'skill');
  assert.equal(byId.skill, 'a');
  assert.equal(byId.skillVia, 'call');
  assert.equal(call({ name: 'b' }).skill, 'b');
  const nameless = call({}, 'call_9');
  assert.equal(nameless.skill, undefined);
  assert.equal(nameless.skillVia, 'call');
});

test('a read of a SKILL.md carries the skill; grep and glob do not', async () => {
  const r = await repo();
  await r.write('skills/x/SKILL.md', '# x\n');
  const read = (tool: any, input: any) => toToolEvent('tool.after', { tool, id: 'call_1', input }, r.dir);
  const direct = read('read', { path: 'skills/x/SKILL.md' });
  assert.equal(direct.tool!.kind, 'read');
  assert.equal(direct.skill, 'x');
  assert.equal(direct.skillVia, 'read');
  assert.equal(read('read', { filePath: 'skills/x/SKILL.md' }).skill, 'x');
  assert.equal(read('grep', { path: 'skills/x/SKILL.md' }).skill, undefined);
  assert.equal(read('glob', { path: 'skills/x/SKILL.md' }).skill, undefined);
});

test('tool.after carries ok from the status and, for shell, the exit code', () => {
  const after = (input: any) => toToolEvent('tool.after', { id: 'call_1', ...input }, '/repo');
  const shell = (exit: any) => ({
    tool: 'shell',
    input: { command: 'x' },
    status: 'completed',
    result: { metadata: { exit } },
  });
  assert.equal(after(shell(1)).ok, false);
  assert.equal(after(shell(0)).ok, true);
  assert.equal(after({ tool: 'read', input: { path: 'a' }, status: 'error' }).ok, false);
  const before = toToolEvent('tool.before', { tool: 'shell', id: 'c', input: { command: 'x' } }, '/repo');
  assert.equal(Object.hasOwn(before, 'ok'), false);
});

// ---- session ownership (issue #74) --------------------------------------------------------------

// One plugin instance per session folder, as OpenCode sets it up, on a server that fans every event
// out to every instance. A session whose folder is another folder gets nothing from this instance.

const OWN = 'ses_owner00000000000000000001';
const FOREIGN = 'ses_foreign0000000000000000001';

const shellInput = (sessionID: any, command: any) => ({
  tool: 'shell',
  codemode: false,
  sessionID,
  agent: 'build',
  messageID: 'm',
  id: `call_${command.replace(/\W/g, '_')}`,
  input: { command },
});
const completedShell = (sessionID: any, command = 'echo hi') => ({
  ...shellInput(sessionID, command),
  status: 'completed',
  result: {
    output: { exitCode: 0, output: 'hi\n' },
    content: [{ type: 'text', text: 'hi\n' }],
    metadata: { status: 'completed', exitCode: 0, exit: 0 },
  },
});
// Returns a deny for a HARNESS_DENY tool.before and context for the three "adds text" events, so a
// served foreign hook would reject, append content or add system text.
const ownershipRecorder = () =>
  recorder(['tool.before', 'tool.after', 'prompt', 'session.start', 'turn.end', 'compact'], (e: any) => {
    if (e.type === 'tool.before') return e.command?.includes('HARNESS_DENY') ? { deny: 'blocked' } : null;
    if (e.type === 'tool.after' || e.type === 'prompt' || e.type === 'session.start') return { context: 'ctx' };
    return null;
  });
// A child's event carries its root as `sessionId` and the child itself as `agentId`; a root's own
// event carries the root as both and `agentId: 'main'`.
const turnEnded = (seen: any, sid: any) =>
  seen.some((s: any) => s.e.type === 'turn.end' && (s.sessionId === sid || s.agentId === sid));
const sessionFolder = (dir: any, sid: any) =>
  join(dir, '.git', 'agent-harness', 'hook-runtime', 'sessions', `opencode-${sid}`);
const compactionMark = (dir: any, sid: any, agentId = 'main') => join(sessionFolder(dir, sid), agentId, 'compacted');

test('foreign session: nothing is dispatched, delivered or written', async () => {
  const saved = process.env.AGENT_HARNESS_TRACE;
  process.env.AGENT_HARNESS_TRACE = '1';
  try {
    const r = await repo();
    const other = await repo();
    const { handler, seen } = ownershipRecorder();
    const p = await plugin({
      dir: r.dir,
      handlers: [handler],
      sessions: {
        [OWN]: { id: OWN, location: { directory: r.dir } },
        [FOREIGN]: { id: FOREIGN, location: { directory: other.dir } },
      },
    });
    turn(p.emit, FOREIGN);
    p.emit('session.compaction.started', FOREIGN);
    p.emit('session.compaction.ended', FOREIGN);
    await until(() => p.calls.settled.includes(FOREIGN), 4000, 'the FOREIGN lookup');
    await sleep(100);
    assert.deepEqual(seen, [], 'no event dispatched');
    assert.deepEqual(p.calls.synthetic, [], 'no synthetic message');
    const trace = join(r.dir, '.git', 'agent-harness', 'hook-runtime', 'trace.jsonl');
    assert.equal(existsSync(trace), false, 'no trace line');
    assert.equal(existsSync(sessionFolder(r.dir, FOREIGN)), false, 'no state folder');
    assert.equal(existsSync(compactionMark(r.dir, FOREIGN)), false, 'no compaction mark');

    // A host that (wrongly) fanned the hooks out too would deny, append content or add system text.
    await p.hooks['execute.before'](shellInput(FOREIGN, 'echo HARNESS_DENY'));
    const after = completedShell(FOREIGN);
    const original = structuredClone(after);
    await p.hooks['execute.after'](after);
    assert.deepEqual(after.result.content, original.result.content, 'no content appended');
    await p.hooks['session.prompt']({ sessionID: FOREIGN, prompt: { text: 'x' } });
    const ctxIn = contextInput(FOREIGN);
    await p.hooks['session.context'](ctxIn);
    assert.deepEqual(systemTexts(ctxIn), [], 'no system text added');
    assert.deepEqual(seen, [], 'still nothing after the hooks');
    assert.deepEqual(p.calls.synthetic, []);

    await p.hooks['execute.before'](shellInput(OWN, 'echo hi'));
    assert.equal(
      (seen as any[]).filter((s) => s.e.type === 'tool.before' && s.sessionId === OWN).length,
      1,
      'the own session is served',
    );
    assert.equal(existsSync(trace), true, 'the control writes a trace line');
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_TRACE;
    else process.env.AGENT_HARNESS_TRACE = saved;
  }
});

test('the same folder is served', async () => {
  const r = await repo();
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [OWN]: { id: OWN, location: { directory: r.dir } } },
  });
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, "the own folder's turn end");
});

test("a subfolder is foreign to the root's instance and served by its own", async () => {
  const r = await repo();
  const sub = join(r.dir, 'src');
  mkdirSync(sub);
  const S = 'ses_subfolder00000000000000001';
  const server = fakeOpencodeServer({
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [S]: { id: S, location: { directory: sub } },
    },
  });
  const rootRec = ownershipRecorder();
  const subRec = ownershipRecorder();
  await plugin({ server, dir: r.dir, handlers: [rootRec.handler] });
  const src = await plugin({ server, dir: sub, handlers: [subRec.handler] });
  await src.hooks['session.prompt']({ sessionID: S, prompt: { text: 'x' } });
  turn(server.emit, S);
  await until(() => turnEnded(subRec.seen, S), 4000, "the subfolder instance's turn end");
  await sleep(100);
  assert.deepEqual(
    rootRec.seen.filter((s: any) => s.sessionId === S),
    [],
    'the root instance sees nothing',
  );
  assert.ok(subRec.seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S));
  assert.ok(subRec.seen.some((s: any) => s.e.type === 'prompt' && s.sessionId === S));
  turn(server.emit, OWN);
  await until(() => turnEnded(rootRec.seen, OWN), 4000, "the root instance's control turn end");
  assert.deepEqual(
    subRec.seen.filter((s: any) => s.sessionId === OWN),
    [],
    'the subfolder instance ignores the root',
  );
});

test('a linked worktree and a nested clone are foreign', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  mkdirSync(join(r.dir, '.wt'), { recursive: true });
  r.git('worktree', 'add', '-q', '-b', 'x', join(r.dir, '.wt', 'x'));
  r.git('init', '-q', 'nested');
  const ids = [
    'ses_worktree00000000000000000001',
    'ses_innerworktree000000000000001',
    'ses_nestedclone00000000000000001',
  ];
  const { handler, seen } = ownershipRecorder();
  const sessions = {
    [OWN]: { id: OWN, location: { directory: r.dir } },
    [ids[0]]: { id: ids[0], location: { directory: wt.dir } },
    [ids[1]]: { id: ids[1], location: { directory: join(r.dir, '.wt', 'x') } },
    [ids[2]]: { id: ids[2], location: { directory: join(r.dir, 'nested') } },
  };
  const p = await plugin({ dir: r.dir, handlers: [handler], sessions });
  for (const sid of ids) p.emit('session.execution.succeeded', sid);
  await until(() => ids.every((sid) => p.calls.settled.includes(sid)), 4000, 'the three foreign lookups');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end'),
    [],
    'none is dispatched',
  );
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, 'the own control turn end');
});

test('another project and a vanished folder are foreign', async () => {
  const r = await repo();
  const other = await repo();
  const GONE = join(tmpdir(), `gone-${Math.random().toString(36).slice(2)}`);
  const OTHER = 'ses_otherproject0000000000000001';
  const GONEID = 'ses_gonefolder00000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [OTHER]: { id: OTHER, location: { directory: other.dir } },
      [GONEID]: { id: GONEID, location: { directory: GONE } },
    },
  });
  p.emit('session.execution.succeeded', OTHER);
  p.emit('session.execution.succeeded', GONEID);
  await until(() => [OTHER, GONEID].every((sid) => p.calls.settled.includes(sid)), 4000, 'the two foreign lookups');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end'),
    [],
    'neither is dispatched',
  );
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, 'the own control turn end');
});

test('an instance without a host folder serves every session', async () => {
  const r = await repo();
  const other = await repo();
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [FOREIGN]: { id: FOREIGN, location: { directory: other.dir } } } });
  const cwd = process.cwd();
  let p: any;
  try {
    process.chdir(r.dir);
    p = await plugin({ server, dir: null, handlers: [handler] });
  } finally {
    process.chdir(cwd);
  }
  turn(server.emit, FOREIGN);
  await until(() => turnEnded(seen, FOREIGN), 4000, 'the foreign turn end');
  assert.equal(p.calls.get.filter((id: any) => id === FOREIGN).length, 1, 'only the walk reads the record');
});

test('a ctx with only worktree serves a subfolder session', async () => {
  const r = await repo();
  const sub = join(r.dir, 'sub');
  mkdirSync(sub);
  await r.write('skills/x/SKILL.md', '# x\n');
  const S = 'ses_worktreesub0000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [S]: { id: S, location: { directory: sub } } } });
  const p = await plugin({ server, dir: null, worktree: r.dir, handlers: [handler] });
  await assert.rejects(p.hooks['execute.before'](shellInput(S, 'echo HARNESS_DENY')), /blocked/);
  turn(server.emit, S);
  await until(() => turnEnded(seen, S), 4000, 'the subfolder turn end');
  // A worktree-only host has no host folder, so the session's own record folder is the base.
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'write',
    id: 'w1',
    input: { path: 'x.ts', content: 'x' },
  });
  const write = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.deepEqual(write.e.files, ['sub/x.ts'], "a native edit resolves against the session's folder");
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'read',
    id: 'r1',
    input: { filePath: '../skills/x/SKILL.md' },
  });
  const read = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.equal(read.e.skill, 'x');
  assert.equal(read.e.skillVia, 'read');
});

test('a child of an owned root is served and counted', async () => {
  const r = await repo();
  const CHILDID = 'ses_ownchild0000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [CHILDID]: { id: CHILDID, parentID: OWN, location: { directory: r.dir } },
    },
  });
  p.emit('session.created', CHILDID, { parentID: OWN, location: { directory: r.dir } });
  await sleep(20);
  p.emit('session.execution.started', CHILDID);
  // The child itself dispatches, not only its parent's background count.
  await p.hooks['execute.before'](shellInput(CHILDID, 'echo child'));
  assert.ok(
    seen.some((s: any) => s.e.type === 'tool.before' && s.agentId === CHILDID),
    'the child dispatches its own hook',
  );
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, "the root's turn end");
  const entry = seen.find((s: any) => s.e.type === 'turn.end' && s.sessionId === OWN);
  assert.equal(entry.e.background, 1, 'the running child is counted');
  p.emit('session.execution.succeeded', CHILDID);
  await until(() => turnEnded(seen, CHILDID), 4000, "the child's own turn end");
});

test('tool paths resolve against the session folder', async () => {
  const r = await repo();
  const sub = join(r.dir, 'sub');
  mkdirSync(sub);
  await r.write('skills/x/SKILL.md', '# x\n');
  const S = 'ses_toolpaths00000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [S]: { id: S, location: { directory: sub } } } });
  const p = await plugin({ server, dir: sub, handlers: [handler] });
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'write',
    id: 'w1',
    input: { path: 'x.ts', content: 'x' },
  });
  const write = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.deepEqual(write.e.files, ['sub/x.ts'], 'a relative path resolves against the session folder');
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'read',
    id: 'r1',
    input: { filePath: '../skills/x/SKILL.md' },
  });
  const read = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.equal(read.e.skill, 'x');
  assert.equal(read.e.skillVia, 'read');
});

test('session.created with a folder decides without get', async () => {
  const r = await repo();
  const other = await repo();
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler] });
  p.emit('session.created', OWN, { location: { directory: r.dir } });
  p.emit('session.created', FOREIGN, { location: { directory: other.dir } });
  await sleep(20);
  p.emit('session.execution.succeeded', OWN);
  p.emit('session.execution.succeeded', FOREIGN);
  await until(() => turnEnded(seen, OWN), 4000, "the own folder's turn end");
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === FOREIGN),
    [],
  );
  assert.deepEqual(
    p.calls.get.filter((id: any) => id === OWN || id === FOREIGN),
    [],
    'the seeded folders decide without a read',
  );
});

test('a seed settles a read in flight', async () => {
  const r = await repo();
  const other = await repo();
  const SEEDED = 'ses_seeded00000000000000000001';
  const clock = lookupClock();
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    sessions: { [SEEDED]: { id: SEEDED, location: { directory: r.dir } } },
    get: (sessionID: any) => (sessionID === SEEDED ? new Promise(() => {}) : Promise.resolve({ id: sessionID })),
  });
  p.emit('session.execution.started', SEEDED);
  await until(() => p.calls.get.includes(SEEDED), 2000, 'the first read');
  p.emit('session.created', SEEDED, { location: { directory: r.dir } });
  await sleep(20);
  p.emit('session.execution.succeeded', SEEDED);
  await until(() => turnEnded(seen, SEEDED), 2000, 'the turn end before any fire');
  clock.fire();
  await sleep(100);
  assert.equal(p.calls.get.filter((id: any) => id === SEEDED).length, 1, 'the seed settled the only read');
  assert.equal(seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === SEEDED).length, 1);

  const SF = 'ses_seedforeign00000000000000001';
  const clock2 = lookupClock();
  const sf = ownershipRecorder();
  const p2 = await plugin({
    dir: r.dir,
    handlers: [sf.handler],
    clock: clock2,
    sessions: {},
    get: (sessionID: any) => (sessionID === SF ? new Promise(() => {}) : Promise.resolve({ id: sessionID })),
  });
  p2.emit('session.execution.started', SF);
  await until(() => p2.calls.get.includes(SF), 2000, 'the SF read');
  p2.emit('session.created', SF, { location: { directory: other.dir } });
  await sleep(20);
  const denied = p2.hooks['execute.before'](shellInput(SF, 'echo HARNESS_DENY'));
  const outcome = await Promise.race([
    denied.then(
      () => 'resolved',
      () => 'rejected',
    ),
    hung(),
  ]);
  assert.equal(outcome, 'resolved', 'the seeded foreign folder settles the hook without a fire');
  p2.emit('session.execution.succeeded', SF);
  await sleep(100);
  assert.deepEqual(
    sf.seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === SF),
    [],
    'not dispatched',
  );
  clock2.fire();
  await sleep(100);
  p2.emit('session.execution.succeeded', SF);
  await sleep(100);
  assert.deepEqual(
    sf.seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === SF),
    [],
    'the late timeout did not overwrite the seed',
  );
  assert.equal(p2.calls.get.filter((id: any) => id === SF).length, 1, 'no retry read for a seeded folder');
});

test('a top-level directory is read too', async () => {
  const r = await repo();
  const other = await repo();
  const TOP = 'ses_topdirectory0000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [TOP]: { id: TOP, directory: other.dir },
    },
  });
  p.emit('session.execution.succeeded', TOP);
  await until(() => p.calls.settled.includes(TOP), 4000, 'the TOP lookup');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === TOP),
    [],
  );
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, 'the own control turn end');
});

test('a record without a folder is served and read once', async () => {
  const r = await repo();
  const PLAIN = 'ses_plain000000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], sessions: { [PLAIN]: { id: PLAIN } } });
  await p.hooks['execute.before'](shellInput(PLAIN, 'echo one'));
  await p.hooks['execute.after'](completedShell(PLAIN));
  await p.hooks['execute.before'](shellInput(PLAIN, 'echo two'));
  turn(p.emit, PLAIN);
  await until(() => turnEnded(seen, PLAIN), 4000, 'the turn end');
  assert.equal(p.calls.get.filter((id: any) => id === PLAIN).length, 1);
});

test('a hooked session with a failing lookup is served', async () => {
  const r = await repo();
  const X = 'ses_hookedfail00000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  await p.hooks['session.prompt']({ sessionID: X, prompt: { text: 'x' } });
  turn(p.emit, X);
  await until(() => turnEnded(seen, X), 4000, 'the turn end after the prompt');
});

test('an unhooked session with a failing lookup is skipped and retried at dispatching events only', async () => {
  const r = await repo();
  const X = 'ses_unhookedfail000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  p.emit('session.execution.succeeded', X);
  await until(() => p.calls.settled.includes(X), 4000, 'the first read');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === X),
    [],
  );
  assert.equal(p.calls.get.filter((id: any) => id === X).length, 1);
  for (let i = 0; i < 10; i++) {
    p.emit('session.text.delta', X);
    p.emit('session.step.started', X);
  }
  await sleep(100);
  assert.equal(p.calls.get.filter((id: any) => id === X).length, 1, 'streamed events never read');
  p.emit('session.execution.succeeded', X);
  await until(() => p.calls.settled.filter((id: any) => id === X).length === 2, 4000, 'the retry read');
  assert.equal(p.calls.get.filter((id: any) => id === X).length, 2);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === X),
    [],
    'still not dispatched',
  );
});

test('a hook during a lookup started by an event still denies', async () => {
  const r = await repo();
  const LATE = 'ses_lateevent000000000000000001';
  const clock = lookupClock();
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, sessions: {}, get: () => new Promise(() => {}) });
  p.emit('session.execution.started', LATE);
  await until(() => p.calls.get.includes(LATE), 2000, 'the event lookup');
  const call = p.hooks['execute.before'](shellInput(LATE, 'echo HARNESS_DENY'));
  clock.fire();
  await assert.rejects(call, /blocked/);
  assert.deepEqual(
    seen.map((s: any) => s.e.type),
    ['session.start', 'tool.before'],
  );
  assert.equal(p.calls.get.filter((id: any) => id === LATE).length, 1);
});

test('a hook is not delayed by a retry read in flight', async () => {
  const r = await repo();
  const LATE = 'ses_lateretry000000000000000001';
  const clock = lookupClock();
  const { handler } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, sessions: {}, get: () => new Promise(() => {}) });
  p.emit('session.execution.succeeded', LATE);
  await until(() => p.calls.get.includes(LATE), 2000, 'the first read');
  clock.fire();
  await sleep(20);
  p.emit('session.execution.started', LATE);
  await until(() => p.calls.get.filter((id: any) => id === LATE).length === 2, 2000, 'the retry read');
  const call = p.hooks['execute.before'](shellInput(LATE, 'echo HARNESS_DENY'));
  const outcome = await Promise.race([
    call.then(
      () => 'resolved',
      () => 'rejected',
    ),
    hung(),
  ]);
  assert.equal(outcome, 'rejected', 'the deny comes without waiting for the held retry read');
  assert.equal(p.calls.get.filter((id: any) => id === LATE).length, 2);
});

test('a hooked session is not retried', async () => {
  const r = await repo();
  const LATE = 'ses_latehooked00000000000000001';
  const clock = lookupClock();
  const { handler } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, sessions: {}, get: () => new Promise(() => {}) });
  const prompt = p.hooks['session.prompt']({ sessionID: LATE, prompt: { text: 'x' } });
  await until(() => p.calls.get.includes(LATE), 2000, 'the prompt read');
  clock.fire();
  await prompt;
  p.emit('session.execution.started', LATE);
  const call = p.hooks['session.context'](contextInput(LATE));
  const outcome = await Promise.race([
    call.then(
      () => 'resolved',
      () => 'rejected',
    ),
    hung(),
  ]);
  assert.equal(outcome, 'resolved', 'no further read for a hooked session');
  await sleep(100);
  assert.equal(p.calls.get.filter((id: any) => id === LATE).length, 1);
});

test('a hook waits on at most one read', async () => {
  const r = await repo();
  const LATE = 'ses_latewait0000000000000000001';
  const clock = lookupClock();
  const { handler } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, sessions: {}, get: () => new Promise(() => {}) });
  const first = p.hooks['execute.before'](shellInput(LATE, 'echo hi'));
  await until(() => p.calls.get.includes(LATE), 2000, 'the read');
  clock.fire();
  await first;
  for (const n of [1, 2]) {
    const call = p.hooks['execute.before'](shellInput(LATE, `echo ${n}`));
    const outcome = await Promise.race([
      call.then(
        () => 'resolved',
        () => 'rejected',
      ),
      hung(),
    ]);
    assert.equal(outcome, 'resolved', `hook ${n} resolved without another read`);
  }
  assert.equal(p.calls.get.filter((id: any) => id === LATE).length, 1);
});

test('a turn end skipped as undecided is not replayed', async () => {
  const r = await repo();
  const LATE = 'ses_undecided000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  p.emit('session.execution.succeeded', LATE);
  await until(() => p.calls.settled.includes(LATE), 4000, 'the first read');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === LATE),
    [],
  );
  await p.hooks['session.prompt']({ sessionID: LATE, prompt: { text: 'x' } });
  await sleep(300);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === LATE),
    [],
    'the skipped turn end is not replayed',
  );
  p.emit('session.execution.succeeded', LATE);
  await until(() => turnEnded(seen, LATE), 4000, 'the second turn end');
  assert.equal(p.calls.get.filter((id: any) => id === LATE).length, 1, 'a hooked session is not retried');
});

test('an undecided compaction mark is recorded once the session is served', async () => {
  const r = await repo();
  const LATE = 'ses_markundecided000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  p.emit('session.compaction.ended', LATE);
  await until(() => p.calls.settled.includes(LATE), 4000, 'the mark lookup');
  await sleep(100);
  const mark = compactionMark(r.dir, LATE);
  assert.equal(existsSync(mark), false, 'no mark written while undecided');
  await p.hooks['session.prompt']({ sessionID: LATE, prompt: { text: 'x' } });
  assert.equal(existsSync(mark), true, 'the accepted hook writes the in-memory mark');
  const ctxIn = contextInput(LATE);
  await p.hooks['session.context'](ctxIn);
  assert.ok(
    seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === LATE && s.e.afterCompact === true),
    'the context hook re-delivers after the compaction',
  );
  assert.equal(existsSync(mark), false, 'the mark is cleared');
});

test('a hook for a session decided foreign is dropped', async () => {
  const r = await repo();
  const other = await repo();
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [FOREIGN]: { id: FOREIGN, location: { directory: other.dir } },
    },
  });
  p.emit('session.execution.succeeded', FOREIGN);
  await until(() => p.calls.settled.includes(FOREIGN), 4000, 'the FOREIGN lookup');
  await sleep(100);
  await p.hooks['execute.before'](shellInput(FOREIGN, 'echo HARNESS_DENY'));
  assert.deepEqual(seen, [], 'the decided foreign session gets no hook');
});

test('a child with a known parent makes no lookup', async () => {
  const r = await repo();
  const CHILDID = 'ses_knownchild000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [CHILDID]: { id: CHILDID, parentID: OWN },
    },
  });
  p.emit('session.created', CHILDID, { parentID: OWN });
  await sleep(20);
  await p.hooks['execute.before'](shellInput(CHILDID, 'echo hi'));
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.agentId === CHILDID));
  assert.equal(p.calls.get.filter((id: any) => id === CHILDID).length, 0);

  // The parent known from an execute.after subagent launch (`noteLaunch`).
  const { handler: launched, seen: launchedSeen } = ownershipRecorder();
  const p2 = await plugin({
    dir: r.dir,
    handlers: [launched],
    sessions: {
      [ROOT2]: { id: ROOT2, location: { directory: r.dir } },
      [CHILD]: { id: CHILD },
    },
  });
  await p2.hooks['execute.after'](fx('execute.after-subagent-completed', r.dir));
  await p2.hooks['execute.before'](fx('execute.before-shell-child', r.dir));
  assert.ok(launchedSeen.some((s: any) => s.e.type === 'tool.before' && s.agentId === CHILD));
  assert.equal(p2.calls.get.filter((id: any) => id === CHILD).length, 0);
});

test('a child with its own folder is decided by it', async () => {
  const r = await repo();
  const R = 'ses_childfolderroot0000000000001';
  const C = 'ses_childwithfolder000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [R]: { id: R } },
    get: (id: any) => {
      if (id === R) throw new Error('nope');
      return { id };
    },
  });
  p.emit('session.created', C, { parentID: R, location: { directory: r.dir } });
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, "the child's turn end");
  p.emit('session.execution.succeeded', R);
  await until(() => p.calls.settled.includes(R), 4000, "the root's lookup");
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === R && s.agentId === 'main'),
    [],
  );
});

test("a child's retry re-reads its root, unless the child is hooked", async () => {
  const r = await repo();
  const R = 'ses_retryroot0000000000000000001';
  const C = 'ses_retrychild000000000000000001';
  let ok = false;
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id === R && !ok) throw new Error('nope');
      if (id === R) return { id: R, location: { directory: r.dir } };
      return { id };
    },
  });
  p.emit('session.created', C, { parentID: R });
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => p.calls.settled.includes(R), 4000, "the root's first lookup");
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && (s.sessionId === C || s.agentId === C)),
    [],
    'the undecided child is skipped',
  );
  ok = true;
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, "the child's retry turn end");
  assert.equal(p.calls.get.filter((id: any) => id === R).length, 2, 'the retry re-read the root');

  const R2 = 'ses_retryroot2000000000000000001';
  const C2 = 'ses_retrychild200000000000000001';
  const hooked = ownershipRecorder();
  const p2 = await plugin({
    dir: r.dir,
    handlers: [hooked.handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  p2.emit('session.created', C2, { parentID: R2 });
  await sleep(20);
  await p2.hooks['session.prompt']({ sessionID: C2, prompt: { text: 'x' } });
  p2.emit('session.execution.succeeded', C2);
  await until(() => turnEnded(hooked.seen, C2), 4000, "the hooked child's turn end");
  assert.equal(p2.calls.get.filter((id: any) => id === R2).length, 1, 'a hooked chain is not retried');
});

test('one session.get per session id', async () => {
  const r = await repo();
  const CHILDID = 'ses_onegetchild00000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [CHILDID]: { id: CHILDID },
    },
  });
  p.emit('session.created', CHILDID, { parentID: OWN });
  await sleep(20);
  await p.hooks['execute.before'](shellInput(OWN, 'echo one'));
  await p.hooks['execute.before'](shellInput(CHILDID, 'echo two'));
  turn(p.emit, OWN);
  turn(p.emit, CHILDID);
  await until(() => seen.filter((s: any) => s.e.type === 'turn.end').length === 2, 4000, 'two turn ends');
  assert.equal(p.calls.get.filter((id: any) => id === OWN).length, 1);
  assert.equal(p.calls.get.filter((id: any) => id === CHILDID).length, 0);
});

test('a parent cycle does not hang ownership', async () => {
  const r = await repo();
  const run = async (get: any) => {
    const { handler, seen } = ownershipRecorder();
    const p = await plugin({
      dir: r.dir,
      handlers: [handler],
      sessions: {},
      get,
    });
    p.emit('session.created', CHILD, { parentID: ROOT2 });
    p.emit('session.created', ROOT2, { parentID: CHILD });
    await sleep(20);
    p.emit('session.execution.succeeded', CHILD);
    await until(() => turnEnded(seen, CHILD) || p.calls.settled.includes(CHILD), 1000, 'the cycle turn end settles');
    const call = p.hooks['execute.before'](shellInput(CHILD, 'echo HARNESS_DENY'));
    const outcome = await Promise.race([
      call.then(
        () => 'resolved',
        () => 'rejected',
      ),
      hung(),
    ]);
    assert.notEqual(outcome, 'hung', 'the hooked cycle call settles');
  };
  await run(undefined);
  await run(() => {
    throw new Error('nope');
  });
});

// ---- session ownership follow-ups ----------------------------------------------------------------

test('a seeded foreign child of an owned root is not served', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_foreignchildroot0000000000001';
  const CHILDID = 'ses_foreignchild00000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [ROOT]: { id: ROOT, location: { directory: r.dir } } },
  });
  turn(p.emit, ROOT);
  await until(() => turnEnded(seen, ROOT), 4000, "the root's turn end");
  p.emit('session.created', CHILDID, { parentID: ROOT, location: { directory: other.dir } });
  await sleep(20);
  p.emit('session.text.delta', CHILDID);
  p.emit('session.execution.succeeded', CHILDID);
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.sessionId === CHILDID || s.agentId === CHILDID),
    [],
    'the seeded foreign child gets nothing through its owned root',
  );
  assert.equal(p.calls.get.filter((id: any) => id === CHILDID).length, 0, 'its seed decides it');
  turn(p.emit, ROOT);
  await until(
    () => seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === ROOT).length === 2,
    4000,
    'the root control turn end',
  );
});

test("a child's seed arriving during its root lookup is not overwritten", async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_lookupseedroot000000000000001';
  const CHILDID = 'ses_lookupseedchild00000000000001';
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const table: any = { [ROOT]: { id: ROOT, location: { directory: r.dir } } };
  const get = async (id: any) => {
    if (id === ROOT) await gate;
    if (!(id in table)) throw new Error(`session ${id} not found`);
    return table[id];
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], sessions: {}, get });
  p.emit('session.created', CHILDID, { parentID: ROOT });
  await sleep(20);
  p.emit('session.execution.succeeded', CHILDID);
  await until(() => p.calls.get.includes(ROOT), 4000, 'the root lookup');
  p.emit('session.created', CHILDID, { parentID: ROOT, location: { directory: other.dir } });
  await sleep(20);
  release();
  await until(() => p.calls.settled.includes(ROOT), 4000, 'the root lookup settling');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.sessionId === CHILDID || s.agentId === CHILDID),
    [],
    'the child seed that arrived during the root read decides it',
  );
  assert.equal(p.calls.get.filter((id: any) => id === CHILDID).length, 0);
  turn(p.emit, ROOT);
  await until(() => turnEnded(seen, ROOT), 4000, 'the root control turn end');
});

test('a hook shares one lookup allowance between the session and its parent', async () => {
  const r = await repo();
  const S = 'ses_budgetchild00000000000000001';
  const P = 'ses_budgetparent0000000000000001';
  let offset = 0;
  const delays: any = [];
  const clock = {
    setTimer: (fn: any, ms: any) => {
      delays.push(ms);
      return setTimeout(fn, ms);
    },
    clearTimer: (timer: any) => clearTimeout(timer),
  };
  let releaseS: any;
  const gate = new Promise((res) => {
    releaseS = res;
  });
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    now: () => Date.now() + offset,
    sessions: {},
    get: (id: any) => (id === S ? gate.then(() => ({ id: S, parentID: P })) : new Promise(() => {})),
  });
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(S), 4000, 'the session read');
  offset = 1500;
  releaseS();
  await until(() => p.calls.get.includes(P), 4000, 'the parent read');
  const outcome = await Promise.race([call.then(() => 'done'), hung()]);
  assert.equal(outcome, 'done', "the hook's wait is bounded by the remaining allowance");
  assert.ok(
    delays.some((ms: any) => ms > 0 && ms <= 600),
    'the bounded wait uses the remaining allowance, not the full read',
  );
  assert.equal(p.calls.get.filter((id: any) => id === P).length, 1);
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === S));
});

test('a parent from session.created wins over the record read during the walk', async () => {
  const r = await repo();
  const S = 'ses_walkparent000000000000000001';
  const P = 'ses_walkparentp00000000000000001';
  const Q = 'ses_walkparentq00000000000000001';
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const table: any = { [P]: { id: P }, [Q]: { id: Q } };
  const get = async (id: any) => {
    if (id === S) {
      await gate;
      return { id: S, parentID: Q };
    }
    if (!(id in table)) throw new Error(`session ${id} not found`);
    return table[id];
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: null, worktree: r.dir, handlers: [handler], sessions: table, get });
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(S), 4000, 'the walk read');
  p.emit('session.created', S, { parentID: P });
  await sleep(20);
  release();
  await call;
  const ev = seen.find((s: any) => s.e.type === 'tool.before');
  assert.equal(ev.sessionId, P, 'the session.created parent wins over the record read');
  assert.equal(ev.agentId, S);
});

test('streamed events do not start a session lookup on a hostless instance', async () => {
  const r = await repo();
  const S = 'ses_streamed000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [S]: { id: S } } });
  const p = await plugin({ server, dir: null, worktree: r.dir, handlers: [handler] });
  p.emit('session.text.delta', S);
  p.emit('session.step.started', S);
  p.emit('session.tool.started', S);
  await sleep(100);
  assert.equal(p.calls.get.filter((id: any) => id === S).length, 0, 'streamed events start no read');
  assert.deepEqual(seen, []);
  p.emit('session.execution.started', S);
  await until(() => p.calls.get.includes(S), 4000, 'the deciding event read');
  await until(
    () => (seen as any[]).some((s) => s.e.type === 'session.start' && s.sessionId === S),
    4000,
    'the session start',
  );
});

test('an execution start retry persists a deferred compaction mark', async () => {
  const r = await repo();
  const LATE = 'ses_deferredmark0000000000000001';
  let ok = false;
  const record = { id: LATE, location: { directory: r.dir } };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      if (!ok) throw new Error('nope');
      return record;
    },
  });
  p.emit('session.compaction.ended', LATE);
  await until(() => p.calls.settled.includes(LATE), 4000, 'the mark lookup');
  await sleep(100);
  const mark = compactionMark(r.dir, LATE);
  assert.equal(existsSync(mark), false, 'no mark written while undecided');
  ok = true;
  p.emit('session.execution.started', LATE);
  await until(() => existsSync(mark), 4000, 'the execution start persists the deferred mark');
  const ctxIn = contextInput(LATE);
  await p.hooks['session.context'](ctxIn);
  assert.ok(
    seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === LATE && s.e.afterCompact === true),
    'the context hook re-delivers after the compaction',
  );
  assert.equal(existsSync(mark), false);
});

test('a failing mark write does not suppress a deny', async () => {
  const r = await repo();
  const LATE = 'ses_markfail0000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => {
      throw new Error('nope');
    },
  });
  p.emit('session.compaction.ended', LATE);
  await until(() => p.calls.settled.includes(LATE), 4000, 'the mark lookup');
  await sleep(100);
  // A directory at the mark file path makes writeFileSync throw.
  mkdirSync(compactionMark(r.dir, LATE), { recursive: true });
  await assert.rejects(p.hooks['execute.before'](shellInput(LATE, 'echo HARNESS_DENY')), /blocked/);
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === LATE));
});

test('a compaction mark is not written after dispose', async () => {
  const r = await repo();
  const LATE = 'ses_markdispose00000000000000001';
  const record = { id: LATE, location: { directory: r.dir } };
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const { handler } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: async () => {
      await gate;
      return record;
    },
  });
  const mark = compactionMark(r.dir, LATE);
  p.emit('session.compaction.ended', LATE);
  await until(() => p.calls.get.includes(LATE), 4000, 'the mark read');
  await p.dispose();
  release();
  await sleep(100);
  assert.equal(existsSync(mark), false, 'no mark is written after dispose');
});

test('an empty folder does not fall through to a top-level directory', async () => {
  const r = await repo();
  const EMPTY = 'ses_emptyfolder00000000000000001';
  const SEEDED = 'ses_emptyseed000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {
      [OWN]: { id: OWN, location: { directory: r.dir } },
      [EMPTY]: { id: EMPTY, location: { directory: '' }, directory: r.dir },
    },
  });
  p.emit('session.created', SEEDED, { location: { directory: '' }, directory: r.dir });
  await sleep(20);
  p.emit('session.execution.succeeded', EMPTY);
  p.emit('session.execution.succeeded', SEEDED);
  await until(() => p.calls.settled.includes(EMPTY), 4000, 'the empty record read');
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === EMPTY),
    [],
    'the empty location.directory decides, not the top-level directory',
  );
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end' && s.sessionId === SEEDED),
    [],
    'the empty seeded folder decides, not the top-level directory',
  );
  turn(p.emit, OWN);
  await until(() => turnEnded(seen, OWN), 4000, 'the own control turn end');
});

test('a hook joining an in-flight parent read is bounded by its allowance', async () => {
  const r = await repo();
  const S = 'ses_joinread000000000000000001';
  const P = 'ses_joinreadparent000000000001';
  const clock = lookupClock();
  const base = Date.now();
  let t = 0;
  let releaseS: any;
  const gate = new Promise((res) => {
    releaseS = res;
  });
  const get = (id: any) => (id === S ? gate.then(() => ({ id: S, parentID: P })) : new Promise(() => {}));
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, now: () => base + t, sessions: {}, get });
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(S), 4000, 'the session read');
  // Another session's turn end starts the shared parent read; the clock holds its 2000 ms budget.
  p.emit('session.execution.succeeded', P);
  await until(() => p.calls.get.includes(P), 4000, 'the shared parent read');
  t = 1700;
  releaseS();
  const outcome = await Promise.race([call.then(() => 'done'), hung()]);
  clock.fire();
  await call;
  assert.equal(outcome, 'done', 'the hook is bounded by its own allowance, not the shared read');
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === S));
});

test('a shortened hook wait does not poison the shared parent record', async () => {
  const r = await repo();
  const other = await repo();
  const S = 'ses_poison00000000000000000001';
  const P = 'ses_poisonparent000000000000001';
  let offset = 0;
  let releaseS: any;
  const gate = new Promise((res) => {
    releaseS = res;
  });
  const get = async (id: any) => {
    if (id === S) {
      await gate;
      return { id: S, parentID: P };
    }
    if (id === P) {
      await sleep(600);
      return { id: P, location: { directory: other.dir } };
    }
    throw new Error(`session ${id} not found`);
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], now: () => Date.now() + offset, sessions: {}, get });
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(S), 4000, 'the session read');
  offset = 1700;
  releaseS();
  const outcome = await Promise.race([call.then(() => 'done'), hung()]);
  assert.equal(outcome, 'done', 'the hook stops waiting after its allowance');
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === S));
  await until(() => p.calls.settled.includes(P), 4000, 'the real parent record');
  assert.equal(p.calls.get.filter((id: any) => id === P).length, 1, 'the shared read was not restarted');
  // The real foreign record is authoritative: the parent's hook is dropped, not served from a miss.
  await assert.doesNotReject(p.hooks['execute.before'](shellInput(P, 'echo HARNESS_DENY')));
  assert.ok(
    !seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === P),
    'the foreign parent is dropped from its real record',
  );
});

test('a terminal event still starts a session on a hostless instance', async () => {
  const r = await repo();
  const S = 'ses_terminal000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: {} });
  const p = await plugin({ server, dir: null, worktree: r.dir, handlers: [handler] });
  p.emit('session.execution.failed', S);
  await until(
    () => seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S),
    4000,
    'the terminal session start',
  );
  assert.equal(p.calls.get.filter((id: any) => id === S).length, 1);
});

test('a hook joining an event-started identity walk stays within its allowance', async () => {
  const r = await repo();
  const S = 'ses_eventidentity0000000000000001';
  const P = 'ses_eventparent00000000000000001';
  const clock = lookupClock();
  let offset = 0;
  const get = (id: any) => {
    if (id === S) return Promise.resolve({ id: S, parentID: P });
    return new Promise(() => {}); // the parent read never resolves; only its held budget ends it
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    now: () => Date.now() + offset,
    sessions: {},
    get,
  });
  // The event starts the session and its identity walk with no hook deadline.
  p.emit('session.execution.started', S);
  await until(() => p.calls.get.includes(P), 4000, 'the event identity walk');
  // The hook computes its deadline synchronously; the allowance then burns down by 1700 ms.
  const call = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  offset = 1700;
  const outcome = await Promise.race([call.then(() => 'done'), hung()]);
  clock.fire();
  await call;
  assert.equal(outcome, 'done', 'the hook does not wait for the event-started identity');
  assert.ok(seen.some((s: any) => s.e.type === 'tool.before' && s.sessionId === S));
});

test('a caller-local identity timeout does not poison the cached identity', async () => {
  const r = await repo();
  const S = 'ses_identitycache00000000000001';
  const P = 'ses_identityparent00000000000001';
  let offset = 0;
  let releaseS: any;
  const gate = new Promise((res) => {
    releaseS = res;
  });
  const get = async (id: any) => {
    if (id === S) {
      await gate;
      return { id: S, parentID: P };
    }
    if (id === P) {
      await sleep(600);
      return { id: P };
    }
    throw new Error(`session ${id} not found`);
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], now: () => Date.now() + offset, sessions: {}, get });
  const first = p.hooks['execute.before'](shellInput(S, 'echo one'));
  await until(() => p.calls.get.includes(S), 4000, 'the session read');
  offset = 1700;
  releaseS();
  const outcome = await Promise.race([first.then(() => 'done'), hung()]);
  assert.equal(outcome, 'done', 'the first hook stops waiting after its allowance');
  await until(() => p.calls.settled.includes(P), 4000, 'the real parent record');
  await sleep(50);
  assert.equal(p.calls.get.filter((id: any) => id === P).length, 1, 'the walk read the parent once');
  await p.hooks['execute.before'](shellInput(S, 'echo two'));
  const last = seen.filter((s: any) => s.e.type === 'tool.before').at(-1);
  assert.equal(last.sessionId, P, 'the cached identity is the real parent, not a caller fallback');
  assert.equal(last.agentId, S);
});

test('a dispose during the final identity wait drops the queued compaction', async () => {
  const r = await repo();
  const S = 'ses_dispcompact000000000000000001';
  const P = 'ses_dispcompactparent00000000001';
  const clock = lookupClock();
  let offset = 0;
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const get = (id: any) => (id === S ? { id: S, parentID: P } : gate.then(() => ({ id: P })));
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    now: () => Date.now() + offset,
    sessions: {},
    get,
  });
  p.emit('session.created', S, { parentID: P, location: { directory: r.dir } });
  await sleep(20);
  // The hook's allowance is spent before its identity lookup, so its startup runs with a fallback
  // identity while the shared identity walk is still waiting on the parent.
  const hook = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  offset = 2500;
  await hook;
  await until(() => p.calls.get.includes(P), 4000, 'the identity parent read');
  // The compaction finds that startup already done and waits only for the shared identity.
  p.emit('session.compaction.started', S);
  await sleep(20);
  await p.dispose();
  // The lookup clock holds the identity's 2000 ms budget until now, so the walk is still pending.
  release(); // the identity resolves after the dispose
  clock.fire();
  await sleep(100);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'compact'),
    [],
    'no compact after dispose',
  );
});

test('a slow startup handler still delivers its context on the first context call', async () => {
  const r = await repo();
  const S = 'ses_slowstart0000000000000000001';
  const clock = lookupClock();
  const BASE = Date.now();
  // A fixed `now()` makes every lookup budget exactly LOOKUP_MS, so the lookup clock holds it.
  const now = () => ({ valueOf: () => BASE, toString: () => '0' });
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const { handler, seen } = recorder(['session.start'], (e: any) =>
    e.type === 'session.start' ? gate.then(() => ({ context: 'startup' })) : null,
  );
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    now,
    sessions: { [S]: { id: S, location: { directory: r.dir } } },
  });
  const ctxIn = contextInput(S);
  const call = p.hooks['session.context'](ctxIn);
  await until(
    () => seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S),
    4000,
    'the startup dispatch',
  );
  // The lookup allowance ends while only the startup handler is still running.
  clock.fire();
  const early = await Promise.race([call.then(() => 'settled'), sleep(300).then(() => 'waiting')]);
  release();
  await call;
  assert.equal(early, 'waiting', 'the hook waits for the startup handler, not for the deadline');
  assert.deepEqual(systemTexts(ctxIn), ['startup'], 'the first context call carries the startup text');
});

test('an execution start during a hook-held deferred mark writes it exactly once', async () => {
  const r = await repo();
  const S = 'ses_heldmark00000000000000000001';
  const P = 'ses_heldmarkparent000000000000001';
  const clock = lookupClock();
  const BASE = Date.now();
  let markWrites = 0;
  // Only the compaction mark turns `now()` into a string, so this counts mark writes exactly while
  // every deadline still behaves like a timestamp.
  const now = () => ({ valueOf: () => BASE, toString: () => `w${++markWrites}` });
  const get = (id: any) => {
    if (id === S) throw new Error('nope');
    return new Promise(() => {}); // the parent read is held until the clock fires
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], clock, now, sessions: {}, get });
  p.emit('session.compaction.ended', S);
  await until(() => p.calls.settled.includes(S), 4000, 'the undecided mark lookup');
  await sleep(20);
  // The seed decides the session own and gives it a parent whose read the hook's identity needs.
  p.emit('session.created', S, { parentID: P, location: { directory: r.dir } });
  await sleep(20);
  const hook = p.hooks['execute.before'](shellInput(S, 'echo hi'));
  await until(() => p.calls.get.includes(P), 4000, 'the identity parent read');
  p.emit('session.execution.started', S);
  await sleep(20); // the accepted execution start joins the write while the hook still holds it
  clock.fire(); // the hook's allowance ends; the held parent read resolves too
  const mark = compactionMark(r.dir, S);
  await until(() => existsSync(mark), 2000, 'the deferred mark once the session is served');
  assert.equal(markWrites, 1, 'one write: never lost and never doubled');
  await hook;
  // The mark is delivered once by the next context call and cleared.
  const first = contextInput(S);
  await p.hooks['session.context'](first);
  assert.equal(
    seen.filter((s: any) => s.e.type === 'session.start' && s.sessionId === S && s.e.afterCompact === true).length,
    1,
    'the compaction context is delivered once',
  );
  assert.equal(existsSync(mark), false, 'the mark is cleared');
  const second = contextInput(S);
  await p.hooks['session.context'](second);
  assert.equal(
    seen.filter((s: any) => s.e.type === 'session.start' && s.sessionId === S && s.e.afterCompact === true).length,
    1,
    'not delivered twice',
  );
});

test('an exhausted allowance still uses a settled identity for the first startup context', async () => {
  const r = await repo();
  const S = 'ses_knownstart000000000000000001';
  const BASE = Date.now();
  let offset = 0;
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const { handler, seen } = recorder(['session.start'], (e: any) =>
    e.type === 'session.start' ? gate.then(() => ({ context: 'startup' })) : null,
  );
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    now: () => BASE + offset,
    sessions: { [S]: { id: S, location: { directory: r.dir } } },
  });
  // An event starts the session and its real identity walk (no hook deadline), so the shared
  // identity is settled while the startup handler is still gated.
  p.emit('session.execution.started', S);
  await until(
    () => seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S),
    4000,
    'the startup dispatch',
  );
  const ctxIn = contextInput(S);
  const call = p.hooks['session.context'](ctxIn);
  offset = 2500; // the hook's 2000 ms lookup allowance is spent before its identity lookup
  const early = await Promise.race([call.then(() => 'settled'), sleep(300).then(() => 'waiting')]);
  release();
  await call;
  assert.equal(early, 'waiting', 'a settled identity makes the hook await the startup, not the deadline');
  assert.deepEqual(systemTexts(ctxIn), ['startup'], 'the first context call carries the startup text');
});

test('a fallback identity leaves a pending compaction mark for one real delivery', async () => {
  const r = await repo();
  const S = 'ses_fallbackmark00000000000000001';
  const P = 'ses_fallbackparent00000000000001';
  const BASE = Date.now();
  let offset = 0;
  let markWrites = 0;
  // Only the compaction mark turns `now()` into a string, so this counts mark writes exactly.
  const now = () => ({ valueOf: () => BASE + offset, toString: () => `w${++markWrites}` });
  let releaseParent: any;
  let releaseStart: any;
  const parentRead = new Promise((res) => {
    releaseParent = res;
  });
  const startup = new Promise((res) => {
    releaseStart = res;
  });
  const get = (id: any) => {
    if (id === S) throw new Error('nope'); // the compaction mark stays undecided
    if (id === P) return parentRead.then(() => ({ id: P }));
    throw new Error(`session ${id} not found`);
  };
  const { handler, seen } = recorder(['session.start'], (e: any) =>
    e.type === 'session.start' ? startup.then(() => ({ context: 'ctx' })) : null,
  );
  const p = await plugin({ dir: r.dir, handlers: [handler], now, sessions: {}, get });
  p.emit('session.compaction.ended', S);
  await until(() => p.calls.settled.includes(S), 4000, 'the undecided mark lookup');
  await sleep(20);
  // The seed decides the session own and gives it a parent whose held read keeps the real identity
  // in flight while the mark write waits for it.
  p.emit('session.created', S, { parentID: P, location: { directory: r.dir } });
  await sleep(20);
  const first = contextInput(S);
  const call = p.hooks['session.context'](first);
  offset = 2500; // the hook's allowance ends while the identity walk waits on the parent
  await sleep(20); // a fallback identity may now be awaiting its startup
  releaseParent();
  await sleep(50); // the real identity (P, S) settles; a background write persists the real mark
  releaseStart();
  await call;
  offset = 0;
  const second = contextInput(S);
  await p.hooks['session.context'](second);
  const delivered = seen.filter(
    (s: any) => s.e.type === 'session.start' && s.e.afterCompact === true && (s.sessionId === S || s.agentId === S),
  ).length;
  assert.equal(delivered, 1, 'one compaction is delivered exactly once across both context calls');
  assert.equal(markWrites, 1, 'the mark is written exactly once');
  assert.equal(existsSync(compactionMark(r.dir, P, S)), false, 'the real mark is consumed');
  assert.equal(existsSync(compactionMark(r.dir, S)), false, 'no fallback-identity mark is left');
  assert.deepEqual(systemTexts(first), [], 'a fallback identity does not consume the pending mark');
  assert.equal(
    seen.filter((s: any) => s.e.type === 'session.start' && s.sessionId === S && s.agentId === 'main').length,
    0,
    'no ordinary (S, main) startup is dispatched with a fallback identity',
  );
});

// ---- final review regressions -------------------------------------------------------------------

test('a session that turns foreign during its startup drops the queued turn end silently', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_lateforeignroot00000000000001';
  const CHILDID = 'ses_lateforeignchild000000000001';
  const saved = process.env.AGENT_HARNESS_TRACE;
  process.env.AGENT_HARNESS_TRACE = '1';
  try {
    let releaseStart: any;
    const startGate = new Promise((res) => {
      releaseStart = res;
    });
    const { handler, seen } = recorder(['session.start', 'turn.end'], (e: any, c: any) => {
      if (e.type === 'session.start' && c.agentId === CHILDID) return startGate.then(() => null);
      if (e.type === 'turn.end') return { block: 'resume' };
      return null;
    });
    const p = await plugin({
      dir: r.dir,
      handlers: [handler],
      sessions: {
        [ROOT]: { id: ROOT, location: { directory: r.dir } },
        [CHILDID]: { id: CHILDID, parentID: ROOT, location: { directory: r.dir } },
      },
    });
    // The child inherits ownership from its known, owned parent.
    p.emit('session.created', ROOT, { location: { directory: r.dir } });
    p.emit('session.created', CHILDID, { parentID: ROOT });
    await sleep(20);
    p.emit('session.execution.succeeded', CHILDID);
    await until(
      () => seen.some((s: any) => s.e.type === 'session.start' && s.agentId === CHILDID),
      4000,
      'the held child startup',
    );
    // While the startup is held, a seed establishes a foreign folder and a second event decides it.
    p.emit('session.created', CHILDID, { parentID: ROOT, location: { directory: other.dir } });
    p.emit('session.compaction.started', CHILDID);
    await sleep(50);
    releaseStart();
    await sleep(200);
    assert.deepEqual(
      seen.filter((s: any) => s.e.type === 'turn.end'),
      [],
      'the queued turn end is not dispatched',
    );
    assert.deepEqual(
      p.calls.synthetic.filter((m: any) => m.sessionID === CHILDID),
      [],
      'no block or notice from the instance that learned it is foreign',
    );
    const trace = join(r.dir, '.git', 'agent-harness', 'hook-runtime', 'trace.jsonl');
    const lines = existsSync(trace)
      ? readFileSync(trace, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    assert.deepEqual(
      lines.filter((line) => line.event === 'turn.end'),
      [],
      'no turn.end trace line',
    );
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_TRACE;
    else process.env.AGENT_HARNESS_TRACE = saved;
  }
});

test('a timed-out first lookup still delivers the post-compaction startup on the first context call', async () => {
  const r = await repo();
  const S = 'ses_reloadmark00000000000000001';
  // A real mark written by one instance survives a reload.
  const before = ownershipRecorder();
  const p1 = await plugin({
    dir: r.dir,
    handlers: [before.handler],
    sessions: { [S]: { id: S, location: { directory: r.dir } } },
  });
  p1.emit('session.compaction.ended', S);
  const mark = compactionMark(r.dir, S);
  await until(() => existsSync(mark), 4000, 'the compaction mark');
  await p1.dispose();

  // The reloaded instance's first lookup for the root session times out while its allowance is spent.
  const clock = lookupClock();
  const BASE = Date.now();
  let offset = 0;
  const { handler, seen } = ownershipRecorder();
  const p2 = await plugin({
    dir: r.dir,
    handlers: [handler],
    clock,
    now: () => BASE + offset,
    sessions: { [S]: { id: S, location: { directory: r.dir } } },
    get: () => new Promise(() => {}),
  });
  const ctxIn = contextInput(S);
  const call = p2.hooks['session.context'](ctxIn);
  await until(() => p2.calls.get.includes(S), 2000, 'the first lookup');
  offset = 2500; // the hook's 2000 ms allowance is spent when the read times out
  clock.fire();
  await call;
  assert.ok(
    seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S && s.e.afterCompact === true),
    'the startup runs after the compaction on the first context call',
  );
  assert.deepEqual(systemTexts(ctxIn), ['ctx'], 'the first context call carries the startup context');
  assert.equal(existsSync(mark), false, 'the mark is consumed');
  assert.equal(p2.calls.get.filter((id: any) => id === S).length, 1, 'the settled miss is not a new lookup');
});

test('a retry that supplies a parent replaces a miss-derived identity', async () => {
  const r = await repo();
  const C = 'ses_provisionalchild00000000001';
  const P = 'ses_provisionalparent0000000001';
  let releaseRetry: any;
  const retryGate = new Promise((res) => {
    releaseRetry = res;
  });
  let lookups = 0;
  const get = (id: any) => {
    if (id === P) return { id: P };
    if (id !== C) throw new Error(`session ${id} not found`);
    lookups++;
    if (lookups === 1) throw new Error('nope');
    return retryGate.then(() => ({ id: C, parentID: P }));
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({ dir: r.dir, handlers: [handler], sessions: {}, get });
  // The first turn end misses.
  p.emit('session.execution.succeeded', C);
  await until(() => p.calls.settled.includes(C), 4000, 'the first miss');
  await sleep(20);
  assert.deepEqual(
    seen.filter((s: any) => s.e.type === 'turn.end'),
    [],
    'the miss is skipped',
  );
  // An execution start holds the retry read.
  p.emit('session.execution.started', C);
  await until(() => p.calls.get.filter((id: any) => id === C).length === 2, 2000, 'the held retry read');
  // A routed hook does not wait for the retry and walks the settled miss: the provisional (C, main).
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  const early = seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1);
  assert.equal(early.agentId, 'main', 'the hook dispatches with the miss-derived root');
  // The released retry supplies the parent, invalidating the provisional identity before the next
  // turn end is queued.
  releaseRetry();
  await until(() => p.calls.settled.filter((id: any) => id === C).length === 2, 2000, 'the retry settling');
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, 'the following turn end');
  const end = seen.filter((s: any) => s.e.type === 'turn.end' && s.agentId === C).at(-1);
  assert.equal(end.sessionId, P, 'the next turn end uses the supplied parent');
  // The child's state folder is the (P, C) one, not a (C, main) fallback.
  p.emit('session.compaction.ended', C);
  await until(() => existsSync(compactionMark(r.dir, P, C)), 4000, "the child's state folder");
  assert.equal(existsSync(compactionMark(r.dir, C)), false, 'no (C, main) state folder');
});

test('a session.created parent replaces a miss-derived identity', async () => {
  const r = await repo();
  const C = 'ses_seedprovisional000000000001';
  const P = 'ses_seedprovisionalparent000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [P]: { id: P } },
    get: (id: any) => {
      if (id === P) return { id: P };
      throw new Error('nope');
    },
  });
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  const early = seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1);
  assert.equal(early.agentId, 'main', 'the miss-derived identity is a root');
  p.emit('session.created', C, { parentID: P });
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, 'the turn end');
  const end = seen.filter((s: any) => s.e.type === 'turn.end' && s.agentId === C).at(-1);
  assert.equal(end.sessionId, P, 'the seed parent replaces the provisional root');
});

test('an empty native edit path is not the session folder', async () => {
  const r = await repo();
  const sub = join(r.dir, 'sub');
  mkdirSync(sub);
  const S = 'ses_emptypath0000000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [S]: { id: S, location: { directory: sub } } } });
  const p = await plugin({ server, dir: sub, handlers: [handler] });
  await p.hooks['execute.after']({ ...completedShell(S), tool: 'write', id: 'w1', input: { path: '', content: 'x' } });
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'edit',
    id: 'e1',
    input: { filePath: '', oldString: 'a', newString: 'b' },
  });
  const writes = seen.filter((s: any) => s.e.type === 'tool.after');
  assert.deepEqual(writes[0].e.files, [], 'an empty input.path is not the folder');
  assert.deepEqual(writes[1].e.files, [], 'an empty input.filePath is not the folder');
});

test('a worktree-only relative edit from a folder outside the checkout is dropped', async () => {
  const r = await repo();
  const other = await repo();
  const S = 'ses_outsidepath00000000000000001';
  const { handler, seen } = ownershipRecorder();
  const server = fakeOpencodeServer({ sessions: { [S]: { id: S, location: { directory: other.dir } } } });
  const p = await plugin({ server, dir: null, worktree: r.dir, handlers: [handler] });
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'write',
    id: 'w1',
    input: { path: 'x.ts', content: 'x' },
  });
  const relative = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.deepEqual(relative.e.files, [], 'a path relative to another folder is not repo-local');
  await p.hooks['execute.after']({
    ...completedShell(S),
    tool: 'write',
    id: 'w2',
    input: { path: join(r.dir, 'x.ts'), content: 'x' },
  });
  const absolute = seen.filter((s: any) => s.e.type === 'tool.after').at(-1);
  assert.deepEqual(absolute.e.files, ['x.ts'], 'an absolute path inside the checkout still resolves');
});

// ---- branch review round 7 regressions ----------------------------------------------------------

// The trace file a plugin instance appends to when AGENT_HARNESS_TRACE=1.
const traceLines = (dir: any) => {
  const file = join(dir, '.git', 'agent-harness', 'hook-runtime', 'trace.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
};
// Runs `fn` with trace writing on, restoring the previous setting.
async function tracing(fn: any) {
  const saved = process.env.AGENT_HARNESS_TRACE;
  process.env.AGENT_HARNESS_TRACE = '1';
  try {
    await fn();
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_TRACE;
    else process.env.AGENT_HARNESS_TRACE = saved;
  }
}

test('a turn end that turns foreign mid-dispatch writes no trace and sends nothing', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_midturnroot00000000000001';
  const CHILDID = 'ses_midturnchild000000000001';
  await tracing(async () => {
    let releaseEnd: any;
    const endGate = new Promise((res) => {
      releaseEnd = res;
    });
    const { handler, seen } = recorder(['turn.end'], (e: any) =>
      e.type === 'turn.end' ? endGate.then(() => ({ block: 'resume' })) : null,
    );
    const p = await plugin({
      dir: r.dir,
      handlers: [handler],
      sessions: {
        [ROOT]: { id: ROOT, location: { directory: r.dir } },
        [CHILDID]: { id: CHILDID, parentID: ROOT },
      },
    });
    // The child inherits ownership from its known, owned parent.
    p.emit('session.created', ROOT, { location: { directory: r.dir } });
    p.emit('session.created', CHILDID, { parentID: ROOT });
    await sleep(20);
    p.emit('session.execution.succeeded', CHILDID);
    await until(
      () => seen.some((s: any) => s.e.type === 'turn.end' && s.agentId === CHILDID),
      4000,
      'the held turn end',
    );
    // The handler already ran; the seed makes the session foreign before the dispatch settles.
    p.emit('session.created', CHILDID, { parentID: ROOT, location: { directory: other.dir } });
    await sleep(50);
    releaseEnd();
    await sleep(200);
    assert.deepEqual(
      p.calls.synthetic.filter((m: any) => m.sessionID === CHILDID),
      [],
      'no block or notice for a foreign session',
    );
    const lines = traceLines(r.dir);
    assert.ok(
      lines.some((line) => line.event === 'session.start'),
      'the control startup is traced',
    );
    assert.deepEqual(
      lines.filter((line) => line.event === 'turn.end'),
      [],
      'no turn.end trace line after the session turned foreign',
    );
  });
});

test('a tool hook that turns foreign mid-dispatch neither denies nor appends', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_midtoolroot000000000000001';
  const BEFORE = 'ses_midtoolbefore00000000001';
  const AFTER = 'ses_midtoolafter000000000001';
  await tracing(async () => {
    let releaseBefore: any;
    let releaseAfter: any;
    const beforeGate = new Promise((res) => {
      releaseBefore = res;
    });
    const afterGate = new Promise((res) => {
      releaseAfter = res;
    });
    const { handler, seen } = recorder(['tool.before', 'tool.after'], (e: any) =>
      e.type === 'tool.before'
        ? beforeGate.then(() => ({ deny: 'blocked' }))
        : afterGate.then(() => ({ context: 'ctx' })),
    );
    const p = await plugin({
      dir: r.dir,
      handlers: [handler],
      sessions: {
        [ROOT]: { id: ROOT, location: { directory: r.dir } },
        [BEFORE]: { id: BEFORE, parentID: ROOT },
        [AFTER]: { id: AFTER, parentID: ROOT },
      },
    });
    p.emit('session.created', ROOT, { location: { directory: r.dir } });
    p.emit('session.created', BEFORE, { parentID: ROOT });
    p.emit('session.created', AFTER, { parentID: ROOT });
    await sleep(20);
    // execute.before: the handler denies, but the session turns foreign before the dispatch settles.
    const beforeCall = p.hooks['execute.before'](shellInput(BEFORE, 'echo HARNESS_DENY'));
    await until(
      () => seen.some((s: any) => s.e.type === 'tool.before' && s.agentId === BEFORE),
      4000,
      'the held tool.before',
    );
    p.emit('session.created', BEFORE, { parentID: ROOT, location: { directory: other.dir } });
    await sleep(50);
    releaseBefore();
    await beforeCall; // resolves: no deny from an instance that learned the session is foreign
    // execute.after: the handler adds context, which must not be appended either.
    const after = completedShell(AFTER);
    const original = structuredClone(after);
    const afterCall = p.hooks['execute.after'](after);
    await until(
      () => seen.some((s: any) => s.e.type === 'tool.after' && s.agentId === AFTER),
      4000,
      'the held tool.after',
    );
    p.emit('session.created', AFTER, { parentID: ROOT, location: { directory: other.dir } });
    await sleep(50);
    releaseAfter();
    await afterCall;
    assert.deepEqual(after.result.content, original.result.content, 'no content appended');
    const lines = traceLines(r.dir);
    assert.ok(
      lines.some((line) => line.event === 'session.start'),
      'the control startup is traced',
    );
    assert.deepEqual(
      lines.filter((line) => line.event === 'tool.before' || line.event === 'tool.after'),
      [],
      'no tool hook trace line after the sessions turned foreign',
    );
  });
});

test('a session.created parent resolves a miss at an ancestor', async () => {
  const r = await repo();
  const C = 'ses_ancestorseedchild000000001';
  const P = 'ses_ancestorseedparent00000001';
  const G = 'ses_ancestorseedroot0000000001';
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id === C) return { id: C, parentID: P };
      if (id === G) return { id: G };
      throw new Error('parent miss');
    },
  });
  // C's walk reaches P, whose read misses: the identity is the provisional (C, main).
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  const early = seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1);
  assert.equal(early.agentId, 'main', 'the ancestor miss is a provisional root');
  // A seed now supplies P's parent, which replaces the provisional identity.
  p.emit('session.created', P, { parentID: G });
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, 'the following turn end');
  const end = seen.filter((s: any) => s.e.type === 'turn.end').at(-1);
  assert.equal(end.sessionId, G, 'the walk now follows the seeded grandparent');
  assert.equal(end.agentId, C, 'as the child');
});

test('a successful retry read resolves a miss at an ancestor', async () => {
  const r = await repo();
  const C = 'ses_ancestorretrychild00000001';
  const P = 'ses_ancestorretryparent0000001';
  let pKnown = false;
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id === C) return { id: C, parentID: P };
      if (id === P) {
        if (!pKnown) throw new Error('parent miss');
        return { id: P }; // a successful retry with no parent of its own
      }
      throw new Error('nope');
    },
  });
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  const early = seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1);
  assert.equal(early.agentId, 'main', 'the ancestor miss is a provisional root');
  // The ancestor's retry read succeeds: the child is (P, C), not a root.
  pKnown = true;
  p.emit('session.execution.started', P);
  await until(() => p.calls.settled.filter((id: any) => id === P).length === 2, 4000, 'the retry read');
  await sleep(20);
  p.emit('session.execution.succeeded', C);
  await until(() => turnEnded(seen, C), 4000, 'the following turn end');
  const end = seen.filter((s: any) => s.e.type === 'turn.end').at(-1);
  assert.equal(end.sessionId, P, 'the walk now follows the retried parent');
  assert.equal(end.agentId, C, 'as the child');
});

test('a mark written under a provisional identity is moved by the correction', async () => {
  const r = await repo();
  const C = 'ses_markmigrationchild00000001';
  const P = 'ses_markmigrationparent0000001';
  const failing = () => {
    throw new Error('nope');
  };
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id === P) return { id: P };
      throw new Error('nope');
    },
  });
  // The prompt's walk misses at the child: the identity is the provisional (C, main).
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  assert.equal(
    seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1).agentId,
    'main',
    'the prompt dispatches as the provisional (C, main)',
  );
  p.emit('session.compaction.ended', C);
  await until(() => existsSync(compactionMark(r.dir, C)), 4000, 'the provisional mark');
  // The correction makes the real identity (P, C).
  p.emit('session.created', C, { parentID: P });
  await sleep(20);
  const ctxIn = contextInput(C);
  await p.hooks['session.context'](ctxIn);
  const delivered = seen.filter((s: any) => s.e.type === 'session.start' && s.e.afterCompact === true);
  assert.equal(delivered.length, 1, 'the compaction is delivered once');
  assert.equal(delivered[0].sessionId, P, 'as the corrected parent');
  assert.equal(delivered[0].agentId, C, 'as the corrected child');
  assert.equal(existsSync(compactionMark(r.dir, C)), false, 'no mark left under the provisional (C, main)');
  assert.equal(existsSync(compactionMark(r.dir, P, C)), false, 'no mark left under the corrected (P, C)');
  // A reload with a failing lookup resolves (C, main) again: the stale mark must be gone.
  await p.dispose();
  const after = ownershipRecorder();
  const p2 = await plugin({ dir: r.dir, handlers: [after.handler], sessions: {}, get: failing });
  await p2.hooks['session.context'](contextInput(C));
  assert.deepEqual(
    after.seen.filter((s: any) => s.e.type === 'session.start' && s.e.afterCompact === true),
    [],
    'the reloaded instance does not deliver the compaction again',
  );
});

test('a mark left under a provisional identity is delivered at most once across a reload', async () => {
  const r = await repo();
  const C = 'ses_reloadmigrationchild0000001';
  const P = 'ses_reloadmigrationparent00001';
  const failing = () => {
    throw new Error('nope');
  };
  const first = ownershipRecorder();
  const p1 = await plugin({
    dir: r.dir,
    handlers: [first.handler],
    sessions: {},
    get: (id: any) => {
      if (id === P) return { id: P };
      throw new Error('nope');
    },
  });
  await p1.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  assert.equal(
    first.seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1).agentId,
    'main',
    'the prompt dispatches as the provisional (C, main)',
  );
  p1.emit('session.compaction.ended', C);
  await until(() => existsSync(compactionMark(r.dir, C)), 4000, 'the provisional mark');
  // The correction arrives, but the instance reloads before any accepted path rewrites the mark.
  p1.emit('session.created', C, { parentID: P });
  await sleep(20);
  await p1.dispose();
  assert.equal(existsSync(compactionMark(r.dir, C)), true, 'the stale mark is kept for the reload');
  const second = ownershipRecorder();
  const p2 = await plugin({ dir: r.dir, handlers: [second.handler], sessions: {}, get: failing });
  await p2.hooks['session.context'](contextInput(C));
  const delivered = [...first.seen, ...second.seen].filter(
    (s) => s.e.type === 'session.start' && s.e.afterCompact === true,
  );
  assert.equal(delivered.length, 1, 'the compaction is delivered exactly once across both instances');
  // Nor a second time within the reloaded instance.
  await p2.hooks['session.context'](contextInput(C));
  assert.equal(
    [...first.seen, ...second.seen].filter((s) => s.e.type === 'session.start' && s.e.afterCompact === true).length,
    1,
    'and not again',
  );
});

test('a correction that keeps the same identity does not delete its mark', async () => {
  const r = await repo();
  const C = 'ses_samepathmarkchild0000000001';
  let known = false;
  let releaseRetry: any;
  const retryGate = new Promise((res) => {
    releaseRetry = res;
  });
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id !== C) throw new Error('nope');
      if (!known) throw new Error('first miss');
      return retryGate.then(() => ({ id: C })); // a successful retry with no parent of its own
    },
  });
  // The first turn end misses and is skipped.
  p.emit('session.execution.succeeded', C);
  await until(() => p.calls.settled.includes(C), 4000, 'the first miss');
  await sleep(20);
  // An execution start holds a retry read; the prompt walks the settled miss and gets (C, main).
  known = true;
  p.emit('session.execution.started', C);
  await until(() => p.calls.get.filter((id: any) => id === C).length === 2, 2000, 'the held retry read');
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  assert.equal(
    seen.filter((s: any) => s.e.type === 'prompt' && s.sessionId === C).at(-1).agentId,
    'main',
    'the prompt dispatches as the provisional (C, main)',
  );
  p.emit('session.compaction.ended', C);
  await until(() => existsSync(compactionMark(r.dir, C)), 4000, 'the provisional mark');
  // The retry succeeds without a parent: the identity is (C, main) again, and an accepted path
  // rewrites the mark under that same path.
  releaseRetry();
  await until(() => p.calls.settled.filter((id: any) => id === C).length === 2, 2000, 'the retry settling');
  await sleep(20);
  await p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'y' } });
  assert.equal(existsSync(compactionMark(r.dir, C)), true, 'the same-path rewrite keeps the mark');
  // The next context hook delivers the compaction exactly once and removes the mark.
  await p.hooks['session.context'](contextInput(C));
  assert.equal(
    seen.filter((s: any) => s.e.type === 'session.start' && s.e.afterCompact === true).length,
    1,
    'the compaction is delivered exactly once',
  );
  assert.equal(existsSync(compactionMark(r.dir, C)), false, 'the mark is consumed');
});

// ---- round 8 regressions: late foreign seeds, overlapping marks, state paths ----------------------

// A plugin over the fake server's ctx whose event stream hands a pushed event to `onEvent` one
// microtask later (the shared fake server's generator takes two). That makes the window between a
// dispatch's ownership check and the caller's visible effect reachable and deterministic: a seed
// pushed from `now()` (the trace timestamp, i.e. after the check) is applied before the caller
// resumes.
async function immediatePlugin({ dir, handlers, sessions = {}, get, now }: any = {}) {
  const server = fakeOpencodeServer({ sessions });
  const f = server.ctx(dir, { get });
  const queue: any = [];
  let wake: any = null;
  const iterable = {
    [Symbol.asyncIterator]() {
      return this;
    },
    next() {
      if (queue.length) return Promise.resolve({ value: queue.shift(), done: false });
      return new Promise((resolve) => {
        wake = () => resolve({ value: queue.shift(), done: false });
      });
    },
    return() {
      return Promise.resolve({ value: undefined, done: true });
    },
    throw(error: any) {
      return Promise.reject(error);
    },
  };
  f.ctx.event.subscribe = () => /** @type {any} */ (iterable);
  const p = createOpencodePlugin({
    runtimeFactory: handlers ? async ({ repoRoot, host }) => createRuntime({ repoRoot, host, handlers }) : undefined,
    now,
  });
  const dispose = await p.setup(f.ctx);
  let disposed = false;
  const once = async () => {
    if (!disposed) {
      disposed = true;
      await dispose();
    }
  };
  cleanups.push(once);
  let evt = 0;
  return {
    ...f,
    dir,
    dispose: once,
    emit(type: any, sessionID: any, data = {}) {
      queue.push({ id: `evt_i${++evt}`, created: Date.now(), type, data: { sessionID, ...data } });
      const w = wake;
      wake = null;
      w?.();
    },
  };
}

test('a foreign seed after the ownership check drops the turn end block', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckroot00000000000001';
  const CHILD = 'ses_latecheckchild000000000001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    // The trace timestamp is the first `now()` after the handler ran: after run's ownership check.
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler, seen } = recorder(['session.start', 'turn.end'], (e: any) => {
    if (e.type !== 'turn.end') return null;
    armed = true;
    return { block: 'resume' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  p.emit('session.execution.succeeded', CHILD);
  await until(
    () => seen.some((s: any) => s.e.type === 'turn.end' && s.agentId === CHILD),
    4000,
    'the turn end dispatch',
  );
  await sleep(100);
  assert.ok(seeded, 'the seed was sent after the ownership check');
  assert.deepEqual(
    p.calls.synthetic.filter((m) => m.sessionID === CHILD),
    [],
    'no block for a session that turned foreign after the check',
  );
});

test('a foreign seed after the ownership check drops the superseded turn end notice', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckstaleroot000000001';
  const CHILD = 'ses_latecheckstalechild00000001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler } = recorder(['session.start', 'turn.end'], (e: any) => {
    if (e.type !== 'turn.end') return null;
    armed = true;
    // Supersede the queued turn end from inside its own handler: the new generation is processed
    // before the dispatch settles.
    p.emit('session.execution.started', CHILD);
    return { block: 'resume', stale: 'old text' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  p.emit('session.execution.succeeded', CHILD);
  await until(() => seeded, 4000, 'the seed after the check');
  await sleep(100);
  assert.deepEqual(
    p.calls.synthetic.filter((m) => m.sessionID === CHILD),
    [],
    'no stale notice for a session that turned foreign after the check',
  );
});

test('a foreign seed after the ownership check drops the deny', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckdenyroot0000000001';
  const CHILD = 'ses_latecheckdenychild000000001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler } = recorder(['tool.before'], (e: any) => {
    if (e.type !== 'tool.before') return null;
    armed = true;
    return { deny: 'blocked' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  await p.hooks['execute.before'](shellInput(CHILD, 'echo HARNESS_DENY'));
  assert.ok(seeded, 'the seed was sent after the ownership check');
  assert.deepEqual(
    p.calls.synthetic.filter((m) => m.sessionID === CHILD),
    [],
    'nothing is delivered',
  );
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), [], 'the deny notice is not queued for a foreign session');
});

test('a foreign seed after the ownership check drops the appended tool context', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckafterroot00000001';
  const CHILD = 'ses_latecheckafterchild0000001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler } = recorder(['tool.after'], (e: any) => {
    if (e.type !== 'tool.after') return null;
    armed = true;
    return { context: 'ctx' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  const input = completedShell(CHILD);
  const original = structuredClone(input);
  await p.hooks['execute.after'](input);
  assert.ok(seeded, 'the seed was sent after the ownership check');
  assert.deepEqual(input.result.content, original.result.content, 'no content is appended for a foreign session');
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), [], 'no context is queued for a foreign session');
});

test('a foreign seed after the ownership check drops the prompt context', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckpromptroot0000001';
  const CHILD = 'ses_latecheckpromptchild000001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler } = recorder(['prompt'], (e: any) => {
    if (e.type !== 'prompt') return null;
    armed = true;
    return { context: 'ctx' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  await p.hooks['session.prompt']({ sessionID: CHILD, prompt: { text: 'x' } });
  assert.ok(seeded, 'the seed was sent after the ownership check');
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), [], 'the prompt context is not queued for a foreign session');
});

test('a foreign seed after the ownership check queues no startup context', async () => {
  const r = await repo();
  const other = await repo();
  const ROOT = 'ses_latecheckstartuproot00001';
  const CHILD = 'ses_latecheckstartupchild0001';
  let armed: any = false;
  let seeded = false;
  let seedForeign: any;
  const now = () => {
    if (armed && !seeded) {
      seeded = true;
      seedForeign();
    }
    return Date.now();
  };
  const { handler } = recorder(['session.start'], (e: any) => {
    if (e.type !== 'session.start') return null;
    armed = true;
    return { context: 'startup' };
  });
  const p = await immediatePlugin({
    dir: r.dir,
    handlers: [handler],
    now,
    sessions: {
      [ROOT]: { id: ROOT, location: { directory: r.dir } },
      [CHILD]: { id: CHILD, parentID: ROOT },
    },
  });
  seedForeign = () => p.emit('session.created', CHILD, { parentID: ROOT, location: { directory: other.dir } });
  p.emit('session.created', ROOT, { location: { directory: r.dir } });
  p.emit('session.created', CHILD, { parentID: ROOT });
  await sleep(20);
  await p.hooks['execute.before'](shellInput(CHILD, 'echo hi')); // the first accepted path starts the session
  assert.ok(seeded, 'the seed was sent after the ownership check');
  // The startup context must not be queued. Once the session is foreign its pending text can only be
  // observed through a flush, which the context hook already skips: this guards the queue itself.
  const ctxIn = contextInput(CHILD);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), [], 'the startup context is not queued for a foreign session');
  assert.deepEqual(p.calls.synthetic, [], 'nothing is delivered for a foreign session');
});

test('an overlapping context hook does not consume a mark another path migrated', async () => {
  const r = await repo();
  const C = 'ses_overlapmarkchild00000000001';
  const P = 'ses_overlapmarkparent0000000001';
  let releaseStart: any;
  const startGate = new Promise((res) => {
    releaseStart = res;
  });
  const { handler, seen } = ownershipRecorder();
  // Every startup is held, so the session's first start (from the prompt) stays pending: a later
  // hook that resolves the same identity blocks inside `begin` on that one startup. The held handler
  // records the dispatch itself, because a held handler delays the next one in the same dispatch.
  const starts = [];
  const heldStart = {
    name: 'held-start',
    events: ['session.start'],
    handle: (e: any, c: any) => {
      starts.push({ sessionId: c.sessionId, agentId: c.agentId, afterCompact: e.afterCompact });
      return startGate.then(() => ({ context: 'startup' }));
    },
  };
  const p = await plugin({
    dir: r.dir,
    handlers: [handler, heldStart],
    sessions: {},
    get: (id: any) => {
      if (id === P) return { id: P };
      throw new Error('nope');
    },
  });
  // The prompt walks the miss: the provisional (C, main), where the compaction mark is written.
  const prompt = p.hooks['session.prompt']({ sessionID: C, prompt: { text: 'x' } });
  await until(() => starts.length === 1, 4000, 'the held startup');
  p.emit('session.compaction.ended', C);
  await until(() => existsSync(compactionMark(r.dir, C)), 4000, 'the provisional mark');
  // The first context hook resolves that provisional identity and blocks on the same held startup.
  const first = p.hooks['session.context'](contextInput(C));
  await sleep(20);
  // While it is held: the seed corrects the identity and an execution start migrates the mark.
  p.emit('session.created', C, { parentID: P });
  await sleep(20);
  p.emit('session.execution.started', C);
  await until(() => existsSync(compactionMark(r.dir, P, C)), 4000, 'the migrated mark');
  assert.equal(existsSync(compactionMark(r.dir, C)), false, 'the provisional mark was migrated');
  releaseStart();
  await first;
  await prompt;
  // The stale hook must not have consumed the compaction: the next context call delivers it once.
  await p.hooks['session.context'](contextInput(C));
  const delivered = seen.filter((s: any) => s.e.type === 'session.start' && s.e.afterCompact === true);
  assert.equal(delivered.length, 1, 'the compaction is delivered exactly once');
  assert.equal(delivered[0].sessionId, P, 'under the corrected parent');
  assert.equal(delivered[0].agentId, C, 'as the child');
  assert.equal(existsSync(compactionMark(r.dir, P, C)), false, 'the migrated mark is consumed');
  assert.equal(existsSync(compactionMark(r.dir, C)), false, 'no provisional mark is left');
});

test('a foreign seed for a session that never had state creates no session directory', async () => {
  const r = await repo();
  const S = 'ses_nostate00000000000000000001';
  const P = 'ses_nostateparent000000000000001';
  const { handler } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: (id: any) => {
      if (id === P) return { id: P };
      throw new Error('nope');
    },
  });
  const sessions = join(r.dir, '.git', 'agent-harness', 'hook-runtime', 'sessions');
  // A hook walks the miss (the provisional (S, main)) and touches no mark.
  await p.hooks['session.prompt']({ sessionID: S, prompt: { text: 'x' } });
  assert.equal(existsSync(sessions), false, 'a hook that touches no mark creates no state directory');
  // The seed supplies the parent of the provisional session: the stale-mark check must not create one.
  p.emit('session.created', S, { parentID: P });
  await sleep(20);
  assert.equal(existsSync(sessions), false, 'invalidating an unmarked session creates no directory');
});

test('a blocked mark store still starts the session and flushes its context', async () => {
  const r = await repo();
  const S = 'ses_blockedmark0000000000000001';
  // A file where the mark directory would be created: every mkdir below it fails, every read does not.
  mkdirSync(join(r.dir, '.git', 'agent-harness'), { recursive: true });
  writeFileSync(join(r.dir, '.git', 'agent-harness', 'hook-runtime'), 'blocked');
  const { handler, seen } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [S]: { id: S, location: { directory: r.dir } } },
  });
  const ctxIn = contextInput(S);
  await p.hooks['session.context'](ctxIn);
  assert.ok(
    seen.some((s: any) => s.e.type === 'session.start' && s.sessionId === S),
    'the startup still runs',
  );
  assert.deepEqual(systemTexts(ctxIn), ['ctx'], 'the startup context is flushed on the first call');
});

// ---- round 9 regression: the identity generation must be read when the wait starts -----------------

// ---- fail-closed arming through execute.before -------------------------------------------------

test('an armed throwing handler makes execute.before throw the deny', async () => {
  const { handler } = recorder(['tool.before'], (_e: any, c: any) => {
    c.failClosed('R');
    throw new Error('boom');
  });
  const p = await plugin({ handlers: [handler] });
  await assert.rejects(
    p.hooks['execute.before'](shellInput(ROOT, 'echo HARNESS_DENY')),
    (err) => err instanceof Error && err.message.startsWith('R\n\nhook rec failed on tool.before: boom'),
  );
});

test('run catch returns the armed deny', async () => {
  const p = await plugin({
    factory: async () => ({
      handlers: [],
      dispatch: async (_event: any, opts: any) => {
        opts.onArm('a', 'R', 'arm');
        throw new Error('boom');
      },
    }),
  });
  await assert.rejects(
    p.hooks['execute.before'](shellInput(ROOT, 'echo HARNESS_DENY')),
    (err) => err instanceof Error && err.message.startsWith('R\n\n'),
  );
});

test('armed deny survives dispose', async () => {
  let armed: any;
  const wasArmed = new Promise((resolve) => {
    armed = resolve;
  });
  let fail: any;
  const gate = new Promise((_resolve, reject) => {
    fail = reject;
  });
  const p = await plugin({
    factory: async () => ({
      handlers: [],
      dispatch: async (event: any, opts: any) => {
        if (event.type !== 'tool.before') return { notices: [] };
        opts.onArm('a', 'R', 'arm');
        armed();
        await gate;
      },
    }),
  });
  const call = p.hooks['execute.before'](shellInput(ROOT, 'echo HARNESS_DENY'));
  await wasArmed;
  await p.dispose();
  fail(new Error('boom'));
  const err = await call.then(
    () => null,
    (e: any) => e,
  );
  assert.ok(err instanceof Error, 'the armed deny is thrown after a dispose');
  assert.ok(err.message.startsWith('R\n\n'), err.message);
});

test('foreign session drops an armed deny', async () => {
  const r = await repo();
  const other = await repo();
  const P = 'ses_armedforeignroot00000000001';
  const C = 'ses_armedforeignchild000000001';
  let armed: any;
  const wasArmed = new Promise((resolve) => {
    armed = resolve;
  });
  let fail: any;
  const gate = new Promise((_resolve, reject) => {
    fail = reject;
  });
  const p = await plugin({
    dir: r.dir,
    sessions: { [P]: { id: P, location: { directory: r.dir } }, [C]: { id: C, parentID: P } },
    factory: async () => ({
      handlers: [],
      dispatch: async (event: any, opts: any) => {
        if (event.type !== 'tool.before') return { notices: [] };
        opts.onArm('a', 'R', 'arm');
        armed();
        await gate;
      },
    }),
  });
  p.emit('session.created', P, { location: { directory: r.dir } });
  p.emit('session.created', C, { parentID: P });
  await sleep(20);
  const call = p.hooks['execute.before'](shellInput(C, 'echo HARNESS_DENY'));
  await wasArmed;
  p.emit('session.created', C, { parentID: P, location: { directory: other.dir } });
  await sleep(20);
  fail(new Error('boom'));
  await call; // a foreign session drops the armed deny instead of throwing
});

test('a correction after the walk settles does not let a stale hook consume the migrated mark', async () => {
  // `begin` must read the identity generation when it starts waiting, not when it resumes: a
  // correction that lands after the walk returned the provisional (C, main) and before `begin`
  // resumes bumps the counter, and a late read would pair the stale identity with the fresh
  // generation. The sweep covers the bounded microtask gap between the walk settling and `begin`
  // resuming; every gap delivers at most once, and the window delivers as the corrected (G, C).
  const corrected = [];
  for (let k = 0; k <= 12; k++) {
    const r = await repo();
    const tag = String(k).padStart(2, '0');
    const C = `ses_gapchild${tag}0000000000001`;
    const P = `ses_gapparent${tag}000000000001`;
    const G = `ses_gaproot${tag}0000000000001`;
    // A mark a previous instance wrote under the provisional (C, main) identity.
    mkdirSync(join(sessionFolder(r.dir, C), 'main'), { recursive: true });
    writeFileSync(compactionMark(r.dir, C), '1');
    let releaseParent: any;
    const parentRead = new Promise((res) => {
      releaseParent = res;
    });
    const { handler, seen } = ownershipRecorder();
    const p = await immediatePlugin({
      dir: r.dir,
      handlers: [handler],
      get: (id: any) => {
        if (id === C) return { id: C, parentID: P };
        if (id === G) return { id: G };
        if (id === P)
          return parentRead.then(() => {
            throw new Error('parent miss');
          });
        throw new Error(`session ${id} not found`);
      },
    });
    // The first context hook walks C -> P; the parent read is held so the gap is controllable.
    const first = p.hooks['session.context'](contextInput(C));
    await until(() => p.calls.get.includes(P), 4000, 'the parent read');
    releaseParent();
    for (let i = 0; i < k; i++) await Promise.resolve();
    p.emit('session.created', P, { parentID: G });
    await first;
    await p.hooks['session.context'](contextInput(C));
    const delivered = seen.filter((s: any) => s.e.type === 'session.start' && s.e.afterCompact === true);
    assert.ok(delivered.length <= 1, `gap ${k}: the compaction is delivered at most once (got ${delivered.length})`);
    if (delivered.length === 1 && delivered[0].sessionId === G && delivered[0].agentId === C) corrected.push(k);
    await p.dispose();
  }
  assert.ok(corrected.length > 0, `the window delivers the compaction as the corrected (G, C) (gaps ${corrected})`);
});

// The requires push rule of the delivery skill's gate, as a rule file (design D2).
const PUSH_RULE_FILE = `---\npointer: "see AGENTS.md"\ngates: ["^\\\\s*git\\\\s+push\\\\b"]\nrequires: ["verify-pass"]\n---\nPush rule.\n`;

test('push gate on OpenCode: a failing verify-pass proof denies execute.before', async () => {
  const r = await repo();
  await r.write('.agents/hooked-rules/push.md', PUSH_RULE_FILE);
  const handler = {
    ...ruleEngine,
    proofs: { 'verify-pass': () => 'verify-pass: the content changed since the last pass' },
  };
  const p = await plugin({ dir: r.dir, handlers: [handler] });
  await assert.rejects(
    p.hooks['execute.before'](shellInput(ROOT, 'git push')),
    (err) =>
      err instanceof Error &&
      err.message.includes('Push rule.') &&
      err.message.includes('verify-pass: the content changed since the last pass'),
  );
});

// ---- characterization tests for Task 6 (added before the complexity split) -----------------------

test('a throwing runtime factory becomes a delivered setup problem, not a throw', async () => {
  const p = await plugin({
    factory: async () => {
      throw new Error('factory down');
    },
  });
  const ctxIn = contextInput(ROOT);
  await p.hooks['session.context'](ctxIn);
  assert.deepEqual(systemTexts(ctxIn), ['hook hook-runtime failed on setup: factory down. Do this step by hand.']);
});

test('setup reads deadlines from harness config and tolerates an unreadable config', async () => {
  const withDeadlines = await repo();
  await withDeadlines.write(
    '.agents/harness.json',
    JSON.stringify({ 'hook-runtime': { deadlines: { 'turn.end': 1234 } } }),
  );
  const unreadable = await repo();
  await unreadable.write('.agents/harness.json', '{not json');
  const plain = await repo();
  for (const r of [plain, withDeadlines]) {
    const { handler, seen } = recorder(['tool.before']);
    const p = await plugin({ dir: r.dir, handlers: [handler] });
    await p.hooks['execute.before'](shellInput(ROOT, 'echo hi'));
    assert.equal(seen.length, 1, 'the plugin still dispatches');
  }
  // An unreadable config is swallowed by setup; the hook then reports the config problem instead of
  // running the handler, but setup itself never throws and the lookup still happens.
  const { handler } = recorder(['tool.before']);
  const p = await plugin({ dir: unreadable.dir, handlers: [handler] });
  await p.hooks['execute.before'](shellInput(ROOT, 'echo hi'));
  assert.ok(p.calls.get.includes(ROOT), 'the hook still reaches the ownership lookup');
});

test('a parent chain past the walk cap resolves to the chain start root and is cached', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => `ses_depthcap${String(i).padStart(18, '0')}`);
  const sessions: any = {};
  ids.forEach((id, i) => {
    sessions[id] = i + 1 < ids.length ? { id, parentID: ids[i + 1] } : { id };
  });
  const { handler, seen } = recorder(['tool.before']);
  const p = await plugin({ handlers: [handler], sessions });
  await p.hooks['execute.before'](shellInput(ids[0], 'echo hi'));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].sessionId, ids[0]);
  assert.equal(seen[0].agentId, 'main', 'the depth cap makes the chain start a root');
  const reads = p.calls.get.length;
  await p.hooks['execute.before'](shellInput(ids[0], 'echo again'));
  assert.equal(p.calls.get.length, reads, 'the root identity is cached');
});

test('a dispose while begin waits for ownership drops the hook', async () => {
  const S = 'ses_disposeown0000000000000001';
  let p: any;
  let arm = false;
  let timers = 0;
  let disposed = false;
  const clock = fakeClock();
  const setTimer = (fn: any, ms: any) => {
    if (arm && ++timers === 1 && !disposed) {
      disposed = true;
      void p.dispose();
    }
    return clock.setTimer(fn, ms);
  };
  const { handler, seen } = recorder(['tool.before']);
  p = await plugin({
    handlers: [handler],
    sessions: {},
    get: () => Promise.reject(new Error('missing')),
    clock: { setTimer, clearTimer: clock.clearTimer },
    now: clock.now,
  });
  arm = true;
  await p.hooks['execute.before'](shellInput(S, 'echo HARNESS_DENY'));
  assert.deepEqual(seen, [], 'nothing is dispatched after the dispose');
});

test('a dispose while begin waits on a deferred mark drops the hook and writes no mark', async () => {
  const r = await repo();
  const S = 'ses_disposemark000000000000001';
  let p: any;
  let arm = false;
  let timers = 0;
  let disposed = false;
  const clock = fakeClock();
  const setTimer = (fn: any, ms: any) => {
    if (arm && ++timers === 3 && !disposed) {
      disposed = true;
      void p.dispose();
    }
    return clock.setTimer(fn, ms);
  };
  const { handler, seen } = recorder(['tool.before']);
  p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: {},
    get: () => Promise.reject(new Error('missing')),
    clock: { setTimer, clearTimer: clock.clearTimer },
    now: clock.now,
  });
  p.emit('session.compaction.ended', S);
  await until(() => p.calls.settled.includes(S), 4000, 'the setMark lookup');
  await sleep(20);
  arm = true;
  await p.hooks['execute.before'](shellInput(S, 'echo HARNESS_DENY'));
  assert.deepEqual(seen, [], 'nothing is dispatched after the dispose');
  assert.equal(existsSync(compactionMark(r.dir, S)), false, 'the deferred mark is not written');
});

test('a turn end whose ownership lookup is held while it turns foreign writes nothing', async () => {
  const r = await repo();
  const other = await repo();
  const S = 'ses_turnforeignheld00000000001';
  let release: any;
  const gate = new Promise((res) => {
    release = res;
  });
  const { handler } = ownershipRecorder();
  const p = await plugin({
    dir: r.dir,
    handlers: [handler],
    sessions: { [S]: { id: S } },
    get: () => gate.then(() => ({ id: S, location: { directory: r.dir } })),
  });
  p.emit('session.execution.succeeded', S);
  await until(() => p.calls.get.includes(S), 4000, 'the held ownership lookup');
  p.emit('session.created', S, { location: { directory: other.dir } });
  release();
  await sleep(100);
  assert.deepEqual(
    p.calls.synthetic.filter((m: any) => m.sessionID === S),
    [],
    'no block or notice',
  );
});

test('an event without a session id is ignored and an event without a numeric created is not traced', async () => {
  const saved = process.env.AGENT_HARNESS_TRACE;
  process.env.AGENT_HARNESS_TRACE = '1';
  try {
    const r = await repo();
    const S = 'ses_createdfallback0000000001';
    const events: any[] = [];
    let wake: any;
    const iterable = {
      [Symbol.asyncIterator]() {
        return this;
      },
      next() {
        if (events.length) return Promise.resolve({ value: events.shift(), done: false });
        return new Promise((res) => {
          wake = () => res({ value: events.shift(), done: false });
        });
      },
      return() {
        return Promise.resolve({ value: undefined, done: true });
      },
    };
    const server = fakeOpencodeServer({ sessions: { [S]: { id: S } } });
    const f = server.ctx(r.dir);
    f.ctx.event.subscribe = () => iterable;
    const { handler, seen } = recorder(['turn.end']);
    const created = createOpencodePlugin({
      runtimeFactory: async ({ repoRoot, host }) => createRuntime({ repoRoot, host, handlers: [handler] }),
    });
    const dispose = await created.setup(f.ctx);
    const push = (ev: any) => {
      events.push(ev);
      const w = wake;
      wake = null;
      w?.();
    };
    push({ type: 'session.execution.succeeded', data: {} });
    push({ type: 'session.execution.succeeded', created: 'not-a-number', data: { sessionID: S } });
    await until(() => seen.some((s: any) => s.e.type === 'turn.end'), 4000, 'the turn end');
    const trace = join(r.dir, '.git', 'agent-harness', 'hook-runtime', 'trace.jsonl');
    const lines = readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(
      lines.some((line: any) => line.event === 'turn.end' && 'hostCreatedAt' in line),
      false,
      'a non-numeric created is not traced',
    );
    await dispose();
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_TRACE;
    else process.env.AGENT_HARNESS_TRACE = saved;
  }
});

test('a delivery timeout neither acks nor releases the charge', async () => {
  const clock = fakeClock();
  const delivered: any[] = [];
  let runs = 0;
  const order: any = [];
  const handler = {
    name: 'timeout',
    events: ['turn.end'],
    handle: () => {
      runs++;
      return { block: 'fix it', ack: () => order.push('ack'), release: () => order.push('release') };
    },
  };
  const p = await plugin({
    handlers: [handler],
    synthetic: async (args: any) => {
      delivered.push(args);
      await new Promise(() => {});
    },
    clock: clock.timers,
    now: clock.now,
    runtimeClock: clock.timers,
  });
  turn(p.emit, ROOT);
  await until(() => delivered.length === 1, 4000, 'the first delivery call');
  assert.deepEqual(delivered, [{ sessionID: ROOT, text: 'fix it', resume: true }]);
  // A second turn end is queued behind the first: the first timeout must let the queue drain, so
  // the handler really ran (not skipped) and the timeout really fired.
  turn(p.emit, ROOT);
  await applied(p);
  await clock.advance(6000); // CALLBACK_MS: the delivery times out
  await until(() => runs === 2 && delivered.length === 2, 4000, 'the queued turn end runs');
  assert.deepEqual(order, [], 'a timed-out delivery leaves its charge and the queue continues');
  await clock.advance(6000);
  await sleep(50);
  assert.deepEqual(order, [], 'the second timed-out delivery also leaves its charge');
  assert.deepEqual(p.calls.synthetic, [], 'the host call never returned');
});

// ---- child launches, running children and completion notices -----------------------------------

const C1 = 'ses_settlechild00000000000001';
const C2 = 'ses_settlechild00000000000002';
const KID_SESSIONS = { ...SESSIONS, [C1]: { id: C1, parentID: ROOT2 }, [C2]: { id: C2, parentID: ROOT2 } };

// Records every event; a child's turn end can be held until `release(child)` and can block.
function kids() {
  const seen: any[] = [];
  const done: string[] = [];
  const held = new Map<string, () => void>();
  const hold = new Set<string>();
  const block = new Set<string>();
  const handler = {
    name: 'kids',
    events: ['tool.before', 'tool.after', 'prompt', 'turn.end'],
    async handle(e: any, c: any) {
      seen.push({ e, agentId: c.agentId });
      if (e.type !== 'turn.end' || c.agentId === 'main') return null;
      if (hold.delete(c.agentId)) await new Promise<void>((r) => held.set(c.agentId, r));
      done.push(c.agentId);
      return block.has(c.agentId) ? { block: 'fix it' } : null;
    },
  };
  const release = (child: string) => {
    held.get(child)!();
    held.delete(child);
  };
  const root = (type: string) => seen.filter((s) => s.agentId === 'main' && s.e.type === type).map((s) => s.e);
  return { seen, done, held, hold, block, handler, release, root };
}

// The recorded `<background-result>` inbox item, naming `child`, on the root's inbox.
function notice(p: any, child: string, root = ROOT2) {
  const { data } = fx('event.inbox-background-result', p.dir);
  data.item.payload.metadata.childID = child;
  p.emit('session.inbox.enqueued', root, { inboxID: data.inboxID, item: data.item });
}
// The recorded subagent launch result, for `child`.
function launchResult(p: any, child = CHILD) {
  const input = fx('execute.after-subagent-completed', p.dir);
  input.result.metadata.sessionID = child;
  input.result.output.sessionID = child;
  return input;
}
// A root prompt; returns the event its handlers received.
async function rootPrompt(p: any, k: any, root = ROOT2) {
  await p.hooks['session.prompt']({ sessionID: root, prompt: { text: 'x' } });
  return k.root('prompt').at(-1);
}
// A root turn end; returns the event its handlers received.
async function rootTurnEnd(p: any, k: any, root = ROOT2) {
  const n = k.root('turn.end').length;
  turn(p.emit, root);
  await until(() => k.root('turn.end').length === n + 1, 4000, 'the root turn end');
  return k.root('turn.end').at(-1);
}
// The child's turn-end dispatch returned (`n`-th time) and its delivery finished.
async function childSettled(k: any, child: string, n = 1) {
  await until(() => k.done.filter((id: string) => id === child).length >= n, 4000, `${child} turn end`);
  await sleep(50);
}
// Starts and ends a child round whose turn end is held; resolves once it is in flight.
async function heldRound(p: any, k: any, child: string) {
  k.hold.add(child);
  turn(p.emit, child);
  await until(() => k.held.has(child), 4000, `${child} held turn end`);
}

test('OpenCode running child: launch carries background true and its id, and a root turn end lists it', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler] });
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  const after = k.root('tool.after')[0];
  assert.deepEqual(after.launch, { background: true, id: CHILD });
  assert.equal('finishedIds' in after, false);
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.backgroundIds, [CHILD]);
  assert.equal(end.background, 1);
});

test('OpenCode child already settled: launch background false; a child turn end has no backgroundIds', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler] });
  turn(p.emit, CHILD);
  await childSettled(k, CHILD);
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  assert.deepEqual(k.root('tool.after')[0].launch, { background: false, id: CHILD });
  const childEnd = k.seen.find((s) => s.agentId === CHILD && s.e.type === 'turn.end').e;
  assert.equal('backgroundIds' in childEnd, false);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false, 'a settled launch queues nothing');
});

test('OpenCode child still settling: launch background true, and the id comes once it settles', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler] });
  await heldRound(p, k, CHILD);
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  const after = k.root('tool.after')[0];
  assert.deepEqual(after.launch, { background: true, id: CHILD });
  assert.equal('finishedIds' in after, false, 'withheld while settling');
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  k.release(CHILD);
  await childSettled(k, CHILD);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [CHILD], 'no notice needed');
});

test('OpenCode child idle with a pending block stays listed', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler] });
  await p.hooks['execute.after'](fx('execute.after-subagent-completed', p.dir));
  await heldRound(p, k, CHILD);
  const end = await rootTurnEnd(p, k);
  assert.equal(end.background, 0);
  assert.deepEqual(end.backgroundIds, [CHILD]);
  k.release(CHILD);
  await childSettled(k, CHILD);
  assert.deepEqual((await rootTurnEnd(p, k)).backgroundIds, []);
});

test('OpenCode notice during settling: delivered from settling up to and including the next root turn end', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  await heldRound(p, k, C1);
  notice(p, C1);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false, 'withheld while settling');
  await p.hooks['execute.before'](shellInput(ROOT2, 'echo before'));
  assert.equal('finishedIds' in k.root('tool.before').at(-1), false);
  k.release(C1);
  await childSettled(k, C1);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
  await p.hooks['execute.before'](shellInput(ROOT2, 'echo after'));
  assert.deepEqual(k.root('tool.before').at(-1).finishedIds, [C1]);
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.finishedIds, [C1]);
  assert.deepEqual(end.backgroundIds, []);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false, 'dropped after the root turn end');
});

test('OpenCode notice after the child settled: the root next event carries it', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  turn(p.emit, C1);
  await childSettled(k, C1);
  notice(p, C1);
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('an inbox item that is not a subagent result queues nothing', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  const { data } = fx('event.inbox-background-result', p.dir);
  data.item.payload.metadata.source = 'user';
  p.emit('session.inbox.enqueued', ROOT2, { item: data.item });
  p.emit('session.inbox.enqueued', ROOT2, { item: { type: 'user', payload: { metadata: { childID: C1 } } } });
  p.emit('session.inbox.enqueued', ROOT2);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
});

test('a child turn end skipped by the ownership gate settles the child', async () => {
  const k = kids();
  const p = await plugin({
    handlers: [k.handler],
    get: async (sid: string) => {
      if (sid === C1) throw new Error('nope');
      return (KID_SESSIONS as any)[sid];
    },
  });
  p.emit('session.execution.started', C1);
  notice(p, C1); // the child is running: withheld
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  p.emit('session.execution.succeeded', C1);
  await applied(p);
  await sleep(200);
  assert.equal(k.done.includes(C1), false, 'no child turn end was dispatched');
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('a child turn end that turns foreign mid-dispatch settles the child', async () => {
  const r = await repo();
  const other = await repo();
  const k = kids();
  const p = await plugin({
    dir: r.dir,
    handlers: [k.handler],
    sessions: {
      [ROOT2]: { id: ROOT2, location: { directory: r.dir } },
      [C1]: { id: C1, parentID: ROOT2 },
    },
  });
  p.emit('session.created', ROOT2, { location: { directory: r.dir } });
  p.emit('session.created', C1, { parentID: ROOT2 });
  await sleep(20);
  await heldRound(p, k, C1);
  notice(p, C1);
  p.emit('session.created', C1, { parentID: ROOT2, location: { directory: other.dir } });
  await applied(p);
  k.release(C1);
  await childSettled(k, C1);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('Resume that cannot be sent: the child settles', async () => {
  const k = kids();
  const p = await plugin({
    handlers: [k.handler],
    sessions: KID_SESSIONS,
    synthetic: async (args: any) => {
      if (args.sessionID === C1) throw new Error('rejected');
    },
  });
  p.emit('session.created', C1, { parentID: ROOT2 });
  k.block.add(C1);
  await heldRound(p, k, C1);
  notice(p, C1);
  await applied(p);
  k.release(C1);
  await childSettled(k, C1);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('a resume that times out settles the child', async () => {
  const clock = fakeClock();
  const k = kids();
  const p = await plugin({
    handlers: [k.handler],
    sessions: KID_SESSIONS,
    synthetic: async (args: any) => {
      if (args.sessionID === C1) await new Promise(() => {});
    },
    clock: clock.timers,
    now: clock.now,
    runtimeClock: clock.timers,
  });
  p.emit('session.created', C1, { parentID: ROOT2 });
  k.block.add(C1);
  p.emit('session.execution.started', C1);
  notice(p, C1); // the child is running: withheld
  p.emit('session.execution.succeeded', C1);
  await childSettled(k, C1);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false, 'still settling while the resume is in flight');
  await clock.advance(6000); // CALLBACK_MS: the resume times out
  await sleep(50);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('Blocked child resumes: a sent resume keeps it settling and its restart keeps the id withheld', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  k.block.add(C1);
  p.emit('session.execution.started', C1);
  notice(p, C1); // the child is running: withheld
  p.emit('session.execution.succeeded', C1);
  await childSettled(k, C1);
  assert.deepEqual(
    p.calls.synthetic.filter((m: any) => m.sessionID === C1),
    [{ sessionID: C1, text: 'fix it', resume: true }],
  );
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false, 'a sent resume keeps it settling');
  p.emit('session.execution.started', C1);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.backgroundIds, [C1]);
  assert.equal('finishedIds' in end, false);
  // The withheld id is delivered once the resumed round settles.
  k.block.delete(C1);
  p.emit('session.execution.succeeded', C1);
  await childSettled(k, C1, 2);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test("a child's restart drops an id being delivered", async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  turn(p.emit, C1);
  await childSettled(k, C1);
  notice(p, C1);
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
  p.emit('session.execution.started', C1);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  assert.deepEqual((await rootTurnEnd(p, k)).backgroundIds, [C1]);
});

test("a launch-queued id stays withheld across the child's restart", async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C2, { parentID: ROOT2 });
  k.block.add(C2);
  await heldRound(p, k, C2);
  await p.hooks['execute.after'](launchResult(p, C2));
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: true, id: C2 });
  k.release(C2);
  await childSettled(k, C2);
  p.emit('session.execution.started', C2);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  k.block.delete(C2);
  p.emit('session.execution.succeeded', C2);
  await childSettled(k, C2, 2);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C2]);
});

test('Child fails while its id is withheld: delivered, and no longer listed', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  await heldRound(p, k, C1);
  notice(p, C1);
  p.emit('session.execution.failed', C1);
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.backgroundIds, []);
  k.release(C1);
});

// The recorded job event of the subagent `child`; it names no `data.sessionID`.
function job(p: any, child: string, status: string, root = ROOT2) {
  const name = status === 'running' ? 'event.job-subagent-running' : 'event.job-subagent-completed';
  const { info } = fx(name, p.dir).data;
  p.emit('experimental.job.updated', undefined, {
    info: { ...info, id: child, childSessionID: child, sessionID: root, status },
  });
}
// A plugin with `C1` as a child of `ROOT2`.
async function withChild() {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  return { k, p };
}
// `C1` goes idle while its job stays running: it waits for its own background work.
async function waitingChild() {
  const { k, p } = await withChild();
  job(p, C1, 'running');
  turn(p.emit, C1);
  await childSettled(k, C1);
  return { k, p };
}

test('OpenCode child waiting for its own background work stays listed', async () => {
  const { k, p } = await waitingChild();
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.backgroundIds, [C1]);
  assert.equal(end.background, 0);
  assert.equal('finishedIds' in end, false);
});

test("a waiting child's notice is delivered when its job ends", async () => {
  const { k, p } = await waitingChild();
  notice(p, C1);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  job(p, C1, 'completed');
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
  assert.deepEqual((await rootTurnEnd(p, k)).backgroundIds, []);
});

test('a job that ends before the notice delivers the id once', async () => {
  const { k, p } = await waitingChild();
  job(p, C1, 'completed');
  notice(p, C1);
  await applied(p);
  const end = await rootTurnEnd(p, k);
  assert.deepEqual(end.finishedIds, [C1]);
  assert.deepEqual(end.backgroundIds, []);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
});

test('a cancelled job of an idle child ends its wait', async () => {
  const { k, p } = await waitingChild();
  job(p, C1, 'cancelled');
  await applied(p);
  assert.deepEqual((await rootTurnEnd(p, k)).backgroundIds, []);
});

test('Turn end finishes while the child waits: the id stays withheld', async () => {
  const { k, p } = await withChild();
  job(p, C1, 'running');
  await heldRound(p, k, C1);
  notice(p, C1);
  await applied(p);
  k.release(C1);
  await childSettled(k, C1);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
});

test('a waiting child that fails is delivered without a job event', async () => {
  const { k, p } = await waitingChild();
  notice(p, C1);
  p.emit('session.execution.failed', C1);
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
  assert.deepEqual((await rootTurnEnd(p, k)).backgroundIds, []);
});

test('a finished child the root continues launches in the background', async () => {
  const { k, p } = await withChild();
  turn(p.emit, C1);
  await childSettled(k, C1);
  job(p, C1, 'running');
  await applied(p);
  await p.hooks['execute.after'](launchResult(p, C1));
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: true, id: C1 });
});

// The order the host gives a continued child: the launch result first, its `running` job after it.
test('a continued child launches in the background before its job event arrives', async () => {
  const { k, p } = await withChild();
  turn(p.emit, C1);
  await childSettled(k, C1);
  await p.hooks['execute.before']({ sessionID: ROOT2, tool: 'subagent', id: 'c2', input: { sessionID: C1 } });
  const launched = launchResult(p, C1);
  launched.result.metadata.status = 'running';
  await p.hooks['execute.after'](launched);
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: true, id: C1 });
});

test('a blocked child whose job completed stays withheld until its next round settles', async () => {
  const { k, p } = await withChild();
  job(p, C1, 'running');
  k.block.add(C1);
  await heldRound(p, k, C1);
  notice(p, C1);
  job(p, C1, 'completed');
  await applied(p);
  k.release(C1);
  await childSettled(k, C1);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  k.block.delete(C1);
  turn(p.emit, C1);
  await childSettled(k, C1, 2);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('an interrupted running child delivers its withheld id', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  p.emit('session.execution.started', C1);
  notice(p, C1);
  await applied(p);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
  p.emit('session.execution.interrupted', C1);
  await applied(p);
  assert.deepEqual((await rootPrompt(p, k)).finishedIds, [C1]);
});

test('Continued child stops the repeat: the continuing tool.before is the last event with its id', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler], sessions: KID_SESSIONS });
  p.emit('session.created', C1, { parentID: ROOT2 });
  turn(p.emit, C1);
  await childSettled(k, C1);
  notice(p, C1);
  await applied(p);
  const cont = fx('execute.before-subagent-continue', p.dir);
  cont.sessionID = ROOT2;
  cont.input.sessionID = C1;
  await p.hooks['execute.before'](cont);
  assert.deepEqual(k.root('tool.before').at(-1).finishedIds, [C1]);
  assert.equal('finishedIds' in (await rootPrompt(p, k)), false);
});

test('a non-completed subagent result has launch background false without id; other tools have none', async () => {
  const k = kids();
  const p = await plugin({ handlers: [k.handler] });
  const failed = fx('execute.after-subagent-completed', p.dir);
  failed.status = 'error';
  await p.hooks['execute.after'](failed);
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: false });
  const task = fx('execute.after-subagent-completed', p.dir);
  task.tool = 'task';
  await p.hooks['execute.after'](task);
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: true, id: CHILD });
  const missing = fx('execute.after-subagent-completed', p.dir);
  delete missing.result.metadata.sessionID;
  await p.hooks['execute.after'](missing);
  assert.deepEqual(k.root('tool.after').at(-1).launch, { background: false });
  await p.hooks['execute.after'](fx('execute.after-shell-completed', p.dir));
  assert.equal('launch' in k.seen.at(-1).e, false);
  await p.hooks['execute.before'](fx('execute.before-subagent-continue', p.dir));
  assert.equal('launch' in k.seen.at(-1).e, false);
});

test('the OpenCode call id is the same at tool.before and tool.after', () => {
  const dir = '/tmp/x';
  const before = toToolEvent('tool.before', fx('execute.before-subagent-continue', dir), dir);
  const after = toToolEvent('tool.after', fx('execute.after-subagent-continue', dir), dir);
  assert.equal(typeof before.tool?.callId, 'string');
  assert.equal(after.tool?.callId, before.tool?.callId);
});

// ---- usage ----------------------------------------------------------------------------------------

const STEP_MODEL = { providerID: 'ollama-cloud', id: 'example-model' };
const TOKENS = { input: 10, output: 5, reasoning: 3, cache: { read: 7, write: 0 } };

const step = (p: any, sid: string, message: string) => {
  p.emit('session.step.started', sid, { assistantMessageID: message, model: STEP_MODEL });
  p.emit('session.step.ended', sid, { assistantMessageID: message, cost: 0.001, tokens: TOKENS });
};

const ledger = (dir: string, root: string, agent: string) =>
  join(dir, '.git', 'agent-harness', 'usage', `opencode-${root}`, `${agent}.jsonl`);

const ledgerIds = (file: string): string[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).id)
    : [];

const usageWait = (file: string, count: number) =>
  until(() => ledgerIds(file).length >= count, HANG_GUARD_MS, `the usage in ${file}`);

test('usage: a root turn records each step with reasoning added to the output', async () => {
  const p = await plugin({ handlers: [] });
  p.emit('session.execution.started', ROOT);
  step(p, ROOT, 'msg_1');
  p.emit('session.execution.succeeded', ROOT);
  const file = ledger(p.dir, ROOT, 'main');
  await usageWait(file, 1);

  const entry = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(entry.output, 8);
  assert.equal(entry.model, 'ollama-cloud/example-model');
  assert.equal(entry.costMicroUsd, 1000);
});

test('usage: a child turn is recorded under the root session', async () => {
  const p = await plugin({ handlers: [] });
  p.emit('session.created', CHILD, { parentID: ROOT2, location: { directory: p.dir } });
  p.emit('session.execution.started', CHILD);
  step(p, CHILD, 'msg_c');
  p.emit('session.execution.succeeded', CHILD);
  const file = ledger(p.dir, ROOT2, CHILD);
  await usageWait(file, 1);
  assert.deepEqual(ledgerIds(file), ['msg_c']);
  assert.equal(existsSync(join(file, '..', 'session.json')), false);
});

test('usage: an interrupted execution records its finished step', async () => {
  const p = await plugin({ handlers: [] });
  p.emit('session.execution.started', ROOT);
  step(p, ROOT, 'msg_i');
  p.emit('session.execution.interrupted', ROOT);
  const file = ledger(p.dir, ROOT, 'main');
  await usageWait(file, 1);
  assert.deepEqual(ledgerIds(file), ['msg_i']);
});

test('usage: a title after the only turn end is recorded without another one', async () => {
  const p = await plugin({ handlers: [] });
  p.emit('session.inbox.enqueued', ROOT, {}, undefined, { durable: { seq: 1 } });
  p.emit('session.execution.started', ROOT);
  step(p, ROOT, 'msg_1');
  p.emit('session.execution.succeeded', ROOT);
  const file = ledger(p.dir, ROOT, 'main');
  await usageWait(file, 1);
  p.emit('session.usage.updated', ROOT, { cost: 0.001, tokens: { ...TOKENS, input: 25 } });
  await usageWait(file, 2);
  assert.equal(JSON.parse(readFileSync(file, 'utf8').trim().split('\n')[1] as string).model, 'unknown');
});

test('usage: a session of another folder records nothing', async () => {
  const other = await repo();
  const p = await plugin({ handlers: [] });
  p.emit('session.created', 'ses_foreign', { location: { directory: other.dir } });
  p.emit('session.execution.started', 'ses_foreign');
  step(p, 'ses_foreign', 'msg_f');
  p.emit('session.execution.succeeded', 'ses_foreign');
  p.emit('session.execution.started', ROOT);
  step(p, ROOT, 'msg_1');
  p.emit('session.execution.succeeded', ROOT);
  await usageWait(ledger(p.dir, ROOT, 'main'), 1);
  assert.equal(existsSync(join(p.dir, '.git', 'agent-harness', 'usage', 'opencode-ses_foreign')), false);
  assert.equal(existsSync(join(other.dir, '.git', 'agent-harness', 'usage')), false);
});

test('usage: a root session start deletes old ledgers, but not after a compaction', async () => {
  const p = await plugin({ handlers: [] });
  const old = () => {
    const folder = join(p.dir, '.git', 'agent-harness', 'usage', 'opencode-long-ago');
    mkdirSync(folder, { recursive: true });
    const file = join(folder, 'main.jsonl');
    writeFileSync(file, '');
    const at = new Date(Date.now() - 200 * 24 * 3600 * 1000);
    utimesSync(file, at, at);
    return folder;
  };
  const folder = old();
  p.emit('session.execution.started', ROOT);
  await until(() => !existsSync(folder), HANG_GUARD_MS, 'the old ledger to be deleted');
  old();
  p.emit('session.compaction.started', ROOT);
  p.emit('session.compaction.ended', ROOT);
  await p.hooks['session.context'](contextInput(ROOT));
  assert.equal(existsSync(folder), true);
});

// ---- calls with an unknown outcome (design D5) ---------------------------------------------------

const OWNER_KEY = Symbol.for('agent-harness.calls-owner');
const newProcess = (name: string) => {
  (globalThis as any)[OWNER_KEY] = name;
};

const callFolder = (dir: string, sid: string) => join(dir, '.git', 'agent-harness', 'calls', `opencode-${sid}`);
function callsOf(dir: string, sid: string): any[] {
  const folder = callFolder(dir, sid);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
}

const done = (input: any, status = 'completed') => ({ ...input, status, result: { content: [], metadata: {} } });
const noticeOf = (input: any) => systemTexts(input).find((t: string) => t.startsWith('hook-runtime: '));

async function contextOf(p: any, sid: string) {
  const input = contextInput(sid);
  await p.hooks['session.context'](input);
  return input;
}

// A process that started one call and then went away, and the plugin of the next process.
async function restarted(sid = ROOT, opts: Record<string, unknown> = {}) {
  newProcess(`first-${Math.random()}`);
  const first = await plugin({ handlers: [] });
  await first.hooks['execute.before'](shellInput(sid, 'make deploy'));
  await first.dispose();
  newProcess(`second-${Math.random()}`);
  return plugin({ dir: first.dir, handlers: [], ...opts });
}

for (const status of ['completed', 'error']) {
  test(`a started call is recorded and removed (${status})`, async () => {
    const p = await plugin({ handlers: [] });
    const call = shellInput(ROOT, 'make');
    await p.hooks['execute.before'](call);
    const [record] = callsOf(p.dir, ROOT);
    assert.equal(record.input, 'make');
    assert.equal(typeof record.owner, 'string');
    await p.hooks['execute.after'](done(call, status));
    assert.deepEqual(callsOf(p.dir, ROOT), []);
  });
}

test('a denied call is not recorded', async () => {
  const p = await plugin({ handlers: [recorder(['tool.before'], () => ({ deny: 'no' })).handler] });
  await assert.rejects(p.hooks['execute.before'](shellInput(ROOT, 'make')), /no/);
  assert.deepEqual(callsOf(p.dir, ROOT), []);
});

test('a restart names the call once, first in system', async () => {
  const p = await restarted();
  const first = await contextOf(p, ROOT);
  assert.match(systemTexts(first)[0]!, /^hook-runtime: 1 tool call /);
  assert.ok(systemTexts(first)[0]!.includes('make deploy'));
  assert.deepEqual(callsOf(p.dir, ROOT), []);
  assert.equal(noticeOf(await contextOf(p, ROOT)), undefined);
});

test('a restart after a compaction still names the call', async () => {
  newProcess('first-compact');
  const first = await plugin({ handlers: [] });
  await first.hooks['execute.before'](shellInput(ROOT, 'make deploy'));
  first.emit('session.compaction.ended', ROOT);
  await until(
    () =>
      existsSync(
        join(
          sessionStateDir({
            repoRoot: first.dir,
            tool: 'hook-runtime',
            host: 'opencode',
            sessionId: ROOT,
            agentId: 'main',
          }),
          'compacted',
        ),
      ),
    HANG_GUARD_MS,
    'the mark',
  );
  await first.dispose();
  newProcess('second-compact');
  const p = await plugin({ dir: first.dir, handlers: [] });
  assert.ok(noticeOf(await contextOf(p, ROOT))?.includes('make deploy'));
});

test('a record stays until the context hook takes the call', async () => {
  const p = await restarted(ROOT, { handlers: [] });
  p.emit('session.execution.started', ROOT);
  await until(() => p.calls.get.includes(ROOT), HANG_GUARD_MS, 'the session start');
  assert.equal(callsOf(p.dir, ROOT).length, 1);
});

test('a reload does not name a running call, and either plugin removes its record', async () => {
  newProcess('same');
  const first = await plugin({ handlers: [] });
  const kept = shellInput(ROOT, 'make one');
  const other = { ...shellInput(ROOT, 'make two'), id: 'call-two' };
  await first.hooks['execute.before'](kept);
  await first.hooks['execute.before'](other);
  const second = await plugin({ dir: first.dir, handlers: [] });
  assert.equal(noticeOf(await contextOf(second, ROOT)), undefined);
  await second.hooks['execute.after'](done(kept));
  await first.dispose();
  await first.hooks['execute.after'](done(other));
  assert.deepEqual(callsOf(first.dir, ROOT), []);
});

test('a call filed before its identity was corrected is still removed', async () => {
  let readable = false;
  const p = await plugin({
    handlers: [],
    get: async (sid: string) => {
      if (sid === CHILD && !readable) throw new Error('not yet');
      return (SESSIONS as any)[sid];
    },
  });
  const call = shellInput(CHILD, 'make');
  await p.hooks['execute.before'](call);
  assert.equal(callsOf(p.dir, CHILD).length, 1);
  readable = true;
  p.emit('session.created', CHILD, { parentID: ROOT2 });
  await until(() => p.server.applied(), HANG_GUARD_MS, 'the event');
  await p.hooks['execute.after'](done(call));
  assert.deepEqual(callsOf(p.dir, CHILD), []);
});

test('a queued turn end keeps the call of the next round', async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { handler, seen } = recorder(['turn.end'], () => held.then(() => null));
  // Strictly increasing, so the next round's call is later than the completion before it.
  let t = Date.now();
  const p = await plugin({ handlers: [handler], now: () => ++t });
  await p.hooks['execute.before'](shellInput(ROOT, 'first round'));
  turn(p.emit, ROOT);
  turn(p.emit, ROOT);
  await until(() => p.server.applied() && seen.length === 1, HANG_GUARD_MS, 'the held turn end');
  await p.hooks['execute.before']({ ...shellInput(ROOT, 'next round'), id: 'call-next' });
  release();
  await until(() => seen.length === 2, HANG_GUARD_MS, 'the queued turn end');
  await until(() => callsOf(p.dir, ROOT).length === 1, HANG_GUARD_MS, 'the close');
  assert.equal(callsOf(p.dir, ROOT)[0].input, 'next round');
});

test('a turn end does not close calls of an earlier process', async () => {
  const { handler, seen } = recorder(['turn.end']);
  const p = await restarted(ROOT, { handlers: [handler] });
  p.emit('session.execution.succeeded', ROOT);
  await until(() => seen.length === 1, HANG_GUARD_MS, 'the turn end');
  await sleep(50);
  assert.equal(callsOf(p.dir, ROOT).length, 1);
  assert.ok(noticeOf(await contextOf(p, ROOT)));
  assert.deepEqual(callsOf(p.dir, ROOT), []);
});

test("a child's call is filed under the root session and named with the child's id", async () => {
  newProcess('first-child');
  const first = await plugin({ handlers: [] });
  await first.hooks['execute.before'](fx('execute.before-shell-child', first.dir));
  assert.equal(callsOf(first.dir, ROOT2)[0]?.agent, CHILD);
  await first.dispose();
  newProcess('second-child');
  const p = await plugin({ dir: first.dir, handlers: [] });
  assert.ok(noticeOf(await contextOf(p, ROOT2))?.includes(`subagent ${CHILD}`));
});

for (const count of [1, 40]) {
  test(`the event: one harness.unknown_call for each of ${count} recovered calls`, async () => {
    const bodies: any[] = [];
    const server = createServer((req, res) => {
      let text = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => (text += chunk));
      req.on('end', () => {
        bodies.push(JSON.parse(text));
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const home = await tempDir();
    await home.write(
      join('.config', 'agent-harness', 'telemetry.json'),
      JSON.stringify({ endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}` }),
    );
    const previous = { HOME: process.env.HOME, budget: process.env.AGENT_HARNESS_SEND_BUDGET_MS };
    process.env.HOME = home.dir;
    process.env.AGENT_HARNESS_SEND_BUDGET_MS = '20000';
    cleanups.push(async () => {
      server.closeAllConnections();
      server.close();
      await home.cleanup();
    });
    try {
      newProcess(`first-many-${count}`);
      const first = await plugin({ handlers: [] });
      for (let i = 0; i < count; i++) await first.hooks['execute.before'](shellInput(ROOT, `make ${i}`));
      await first.dispose();
      newProcess(`second-many-${count}`);
      const p = await plugin({ dir: first.dir, handlers: [] });
      await contextOf(p, ROOT);
      const unknown = () =>
        bodies
          .flatMap((b) => b.resourceLogs[0].scopeLogs[0].logRecords)
          .filter((r) => r.body.stringValue === 'harness.unknown_call')
          .map((r) =>
            Object.fromEntries(r.attributes.map((a: any) => [a.key, a.value.stringValue ?? a.value.intValue])),
          );
      await until(() => unknown().length >= count, HANG_GUARD_MS, 'the events');
      assert.equal(unknown().length, count);
      assert.equal(unknown()[0]['agent.host'], 'opencode');
      assert.equal(unknown()[0].reported_by, 'runtime');
    } finally {
      process.env.HOME = previous.HOME;
      if (previous.budget === undefined) delete process.env.AGENT_HARNESS_SEND_BUDGET_MS;
      else process.env.AGENT_HARNESS_SEND_BUDGET_MS = previous.budget;
    }
  });
}
