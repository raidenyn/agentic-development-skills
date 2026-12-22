// The turn-end stop reminder (spec "Once-per-phase block at turn end", "Stop block text and
// record", "Undelivered block is not recorded", "Coexists with other turn-end blocks"): the main
// context of an armed session blocks once per pending finalize phase, the block is the stop line
// plus the capped rule texts, the phase is recorded under the session lock, and the block's
// `release` removes that record so an undelivered block blocks again. The handler never marks the
// stop rules delivered and never takes the ledger lock in this path.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { HANG_GUARD_MS } from '../../support/process.mts';
import { fakeRepo } from '../../support/temp.mts';

import { createRuleEngineHandler } from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { PLUGINS } from './plugin-set.mts';
import { blockText, CONTEXT_CAP } from '../../../modules/rule-engine/src/rule-engine/lib/deliver.mts';
import { STOP_LINE } from '../../../modules/superspec-guards/src/superspec-guards/lib/finalize.mts';
import { FOREGROUND_DENY } from '../../../modules/execution/src/conductor-guards/lib/foreground.mts';
import { holdLock } from '../../../modules/rule-engine/src/rule-engine/lib/ledger.mts';
import { sessionDir, SESSION_FILE, withSession } from '../../../modules/rule-engine/src/rule-engine/lib/session.mts';
import { StopError } from '../../../modules/rule-engine/api/lib/git-layout.mts';

const handlerMod = createRuleEngineHandler({ plugins: PLUGINS });
const h = handlerMod;

const STOPPED = 'superspec-finalize-pending';
const CONFIG = { stops: [STOPPED] };
const STOP_TEXT = 'Finalize before you stop.';

// The stop line and text cap the spec requires, pinned as literals so a change to the production
// exports fails the tests rather than moving the expectations with it.
const LIMIT = 9000;
const stopLine = (name: any) =>
  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to ask the user, or the user told you to stop, say which and end your turn; the next stop is not blocked.`;

const cleanups: any = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter: any, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const STOP_RULE = RULE(
  ['stops: ["superspec-finalize-pending"]', 'skills: ["openspec-verify-change"]'].join('\n'),
  `${STOP_TEXT}\n`,
);
const STOP_ONLY = RULE('stops: ["superspec-finalize-pending"]', `${STOP_TEXT}\n`);
const APPLY = '# Apply\n\n**Iteration**: 1\n';
const PASS = '# Verify\n\n**Iteration**: 1\n\n- [x] ✅ PASS\n';
const changePath = (...parts: any[]) => join('openspec', 'changes', ...parts);

async function repo(files = {}) {
  const r = await fakeRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const stateDirOf = (r: any, agent = 'main') => join(r.dir, '.state', agent);
const sessionDirOf = (r: any) => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });
const sessionPath = (r: any) => join(sessionDirOf(r), SESSION_FILE);
const ledgerPath = (r: any, agent = 'main') => join(stateDirOf(r, agent), 'ledger.json');
const lockPath = (r: any) => join(sessionDirOf(r), 'ledger.lock');
const stored = (r: any) => JSON.parse(readFileSync(sessionPath(r), 'utf8'));
const storedLedger = (r: any, agent = 'main') => JSON.parse(readFileSync(ledgerPath(r, agent), 'utf8'));
const empty = () => ({ version: 1, stops: [] as any[], plugins: {} as Record<string, any> });
const GUARDS = 'superspec-guards';
const withGuards = (slot: any) => ({ ...empty(), plugins: { [GUARDS]: { changes: [], applied: false, ...slot } } });
const armed = (changes: string[], stops: any[] = []) => ({ ...withGuards({ changes, applied: true }), stops });
// What one finalize record's key says.
const phaseOf = ({ key }: any) => {
  const [change, iteration, verify] = key.split('\0');
  return { change, iteration: Number(iteration), verify };
};

// An armed session, as arming and the `openspec --change` calls would have left it.
function seed(r: any, state: any) {
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), JSON.stringify(state));
}

/**
 * A repo with the predicate switched on in the context, a stop rule, `add-x` pending, and an armed
 * session that holds `add-x`.
 */
async function stopRepo({
  changes = ['add-x'],
  files = {},
  state,
}: {
  changes?: string[];
  files?: Record<string, string>;
  state?: any;
} = {}) {
  const r = await repo({
    '.agents/hooked-rules/z-stop.md': STOP_RULE,
    [changePath('add-x', 'apply.md')]: APPLY,
    ...files,
  });
  seed(r, state ?? armed(changes));
  return r;
}

interface ContextOptions {
  agentId?: string;
  deadline?: number;
  signal?: AbortSignal;
  config?: Record<string, any>;
}

function context(
  r: any,
  { agentId = 'main', deadline = Date.now() + HANG_GUARD_MS, signal, config = CONFIG }: ContextOptions = {},
) {
  return {
    repoRoot: r.dir,
    host: 'claude-code',
    sessionId: 's1',
    agentId,
    deadline,
    signal: signal ?? new AbortController().signal,
    stateDir: stateDirOf(r, agentId),
    config,
    proof: async () => null,
    trace: () => {},
    failClosed: () => {},
  };
}

/** @param {any} r @param {any} event @param {ContextOptions} [opts] */
const call = (r: any, event: any, opts: any = {}): any => h.handle(structuredClone(event), context(r, opts));

const turnEnd = (background = 0): any => ({ type: 'turn.end', host: 'claude-code', background });
const skill = (name: any): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
});
const prompt = (text: any): any => ({ type: 'prompt', host: 'opencode', prompt: text });
const _shellAfter = (command: any): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ok: true,
});

// ---- the stop path ------------------------------------------------------------------------------

test('first stop blocks', async () => {
  const r = await stopRepo();
  const out = await call(r, turnEnd());
  assert.ok(out !== null && typeof out.block === 'string', 'the turn end is blocked');
  assert.ok(out.block.startsWith(stopLine('add-x')), 'the block starts with the stop line naming the change');
  assert.ok(out.block.includes(STOP_TEXT), 'and holds the stop rule text');
  assert.equal(out.block, `${stopLine('add-x')}\n\n${STOP_TEXT}`, 'the stop line, one blank line, then the rule');
  assert.equal(out.ack, undefined, 'the block carries no ack');
  assert.equal(typeof out.release, 'function');
  const { stops } = stored(r);
  assert.equal(stops.length, 1);
  assert.equal(stops[0].stop, 'superspec-finalize-pending');
  assert.deepEqual(phaseOf(stops[0]), { change: 'add-x', iteration: 1, verify: 'none' });
  assert.equal(typeof stops[0].id, 'string');
  assert.notEqual(stops[0].id, '');
});

test('same phase passes after a block', async () => {
  const r = await stopRepo();
  assert.ok((await call(r, turnEnd()))?.block, 'the phase blocks once');
  assert.equal(await call(r, turnEnd()), null, 'the same phase does not block again');
  assert.equal(stored(r).stops.length, 1, 'no second record');
});

test('verify pass blocks again', async () => {
  const r = await stopRepo();
  assert.ok((await call(r, turnEnd()))?.block);
  await r.write(changePath('add-x', 'verify.md'), PASS);
  const out = await call(r, turnEnd());
  assert.ok(out !== null, 'a new phase blocks again');
  assert.ok(out.block.startsWith(stopLine('add-x')));
  const { stops } = stored(r);
  assert.equal(stops.length, 2, 'the pass phase is its own record');
  assert.deepEqual(stops.map(phaseOf), [
    { change: 'add-x', iteration: 1, verify: 'none' },
    { change: 'add-x', iteration: 1, verify: 'pass' },
  ]);
});

test('subagent passes', async () => {
  const r = await stopRepo();
  const before = readFileSync(sessionPath(r), 'utf8');
  assert.equal(await call(r, turnEnd(), { agentId: 'sub' }), null, 'only the main agent blocks');
  assert.deepEqual(stored(r).stops, [], 'a subagent writes no record');
  assert.equal(readFileSync(sessionPath(r), 'utf8'), before, 'the session is unchanged');
});

test('background passes', async () => {
  const r = await stopRepo();
  assert.equal(await call(r, turnEnd(1)), null, 'running subagents pass');
  assert.deepEqual(stored(r).stops, []);
});

test('unarmed passes', async () => {
  const r = await stopRepo({ state: { ...empty(), changes: ['add-x'], applied: false } });
  const before = readFileSync(sessionPath(r), 'utf8');
  assert.equal(await call(r, turnEnd()), null, 'a session that never applied does not block');
  assert.deepEqual(stored(r).stops, []);
  assert.equal(readFileSync(sessionPath(r), 'utf8'), before, 'nothing is written');
});

test('not switched on passes', async () => {
  const r = await repo({ [changePath('add-x', 'apply.md')]: APPLY });
  seed(r, armed(['add-x']));
  assert.equal(await call(r, turnEnd(), { config: {} }), null);
  assert.deepEqual(stored(r).stops, []);
});

test('release re-arms', async () => {
  const r = await stopRepo();
  const first = await call(r, turnEnd());
  assert.ok(first?.block);
  assert.equal(stored(r).stops.length, 1);
  await (first as any).release();
  assert.deepEqual(stored(r).stops, [], 'the release removes the record');
  const second = await call(r, turnEnd());
  assert.ok(second?.block, 'the same phase blocks again');
  assert.ok(second.block.startsWith(stopLine('add-x')));
});

test('release after the deadline', { timeout: HANG_GUARD_MS }, async () => {
  const r = await stopRepo();
  const clock = fakeClock(Date.now());
  const handler = createRuleEngineHandler({ clock, plugins: PLUGINS });
  const controller = new AbortController();
  const ctx = context(r, { deadline: clock.now() + 20000, signal: controller.signal });
  const first = await handler.handle(structuredClone(turnEnd()), ctx);
  assert.ok((first as any)?.block, 'the block is obtained while the event is live');
  ctx.deadline = clock.now() - 1;
  controller.abort(new Error('deadline'));
  await clock.advance(100);
  await (first as any).release();
  assert.deepEqual(stored(r).stops, [], 'the release is not bounded by the event deadline');
});

test('an expired turn end passes without a block', { timeout: HANG_GUARD_MS }, async () => {
  const r = await stopRepo();
  const clock = fakeClock(Date.now());
  const handler = createRuleEngineHandler({ clock, plugins: PLUGINS });
  const held = await holdLock(sessionDirOf(r));
  try {
    const late = handler.handle(structuredClone(turnEnd()), context(r, { deadline: clock.now() + 50 }));
    await untilPending(clock, 1);
    await clock.advance(120);
    assert.equal(await late, null, 'the expired event returns nothing instead of a block');
  } finally {
    await held.release();
  }
  assert.deepEqual(stored(r).stops, [], 'an expired turn end records nothing');
});

test('the exported stop line and text cap are the spec values', () => {
  assert.equal(CONTEXT_CAP, LIMIT);
  assert.equal(STOP_LINE('add-x'), stopLine('add-x'));
});

test('nothing fits under the cap', async () => {
  const rule = {
    name: 'big.md',
    path: '.agents/hooked-rules/big.md',
    sha256: '0'.repeat(64),
    pointer: 'see AGENTS.md',
    skills: [],
    commands: [],
    gates: [],
    stops: [STOPPED],
    requires: [],
    exempt: [],
    protects: [],
    body: 'x'.repeat(LIMIT),
  };
  assert.equal(blockText([rule], STOP_LINE('add-x')), stopLine('add-x'), 'the block is the stop line alone');
  const line = stopLine('add-x');
  const room = LIMIT - Buffer.byteLength(line, 'utf8') - 2;
  const fits = { ...rule, name: 'fits.md', body: 'y'.repeat(room) };
  assert.equal(
    blockText([fits], STOP_LINE('add-x')),
    `${line}\n\n${'y'.repeat(room)}`,
    'a rule that just fits is included',
  );
  const over = { ...rule, name: 'over.md', body: 'y'.repeat(room + 1) };
  assert.equal(blockText([over], STOP_LINE('add-x')), line, 'the stop line and the blank line count against the cap');
});

test('two pending changes block one per turn end, in name order', async () => {
  const r = await repo({
    '.agents/hooked-rules/z-stop.md': STOP_RULE,
    [changePath('b-change', 'apply.md')]: APPLY,
    [changePath('a-change', 'apply.md')]: APPLY,
  });
  seed(r, armed(['b-change', 'a-change']));
  const first = await call(r, turnEnd());
  assert.ok(first?.block);
  assert.ok(first.block.startsWith(stopLine('a-change')), 'the first pending change by name blocks');
  const second = await call(r, turnEnd());
  assert.ok(second?.block, 'the next turn end blocks for the other change');
  assert.ok(second.block.startsWith(stopLine('b-change')));
  assert.equal(await call(r, turnEnd()), null, 'both phases are recorded');
});

test('the 40 newest stop records are kept', async () => {
  const records = Array.from({ length: 40 }, (_, i) => ({
    stop: 'superspec-finalize-pending',
    key: `c${String(i).padStart(2, '0')}\x001\x00none`,
    id: `id-${i}`,
  }));
  const r = await stopRepo({ state: armed(['add-x'], records) });
  const out = await call(r, turnEnd());
  assert.ok(out?.block);
  const { stops } = stored(r);
  assert.equal(stops.length, 40, 'the write keeps 40 records');
  assert.equal(
    stops.some((record: any) => record.id === 'id-0'),
    false,
    'the oldest record is dropped',
  );
  assert.equal(stops[0].id, 'id-1', 'the rest keep their order');
  assert.equal(phaseOf(stops.at(-1)).change, 'add-x', 'the new record is the newest');
});

test('block does not mark delivered', async () => {
  const r = await stopRepo();
  assert.ok((await call(r, turnEnd()))?.block);
  assert.equal(existsSync(ledgerPath(r)), false, 'the stop path takes no ledger lock and writes no ledger');
  assert.deepEqual(await call(r, skill('openspec-verify-change')), { context: STOP_TEXT });
  assert.equal(storedLedger(r).entries['z-stop.md'].state, 'delivered', 'the skill delivery records it');
});

test('unreadable receipt fails open', async () => {
  const r = await repo({ '.agents/hooked-rules/z-stop.md': STOP_RULE });
  seed(r, armed(['add-x']));
  mkdirSync(join(r.dir, changePath('add-x', 'apply.md')), { recursive: true });
  await assert.rejects(call(r, turnEnd()), (error: any) => {
    assert.ok(error instanceof StopError);
    assert.equal(/** @type {Error} */ (error).name, 'StopError');
    return true;
  });
  assert.deepEqual(stored(r).stops, [], 'nothing is recorded');
});

test('stop-only rule never delivered at moments', async () => {
  const r = await repo({
    '.agents/hooked-rules/z-stop.md': STOP_ONLY,
    [changePath('add-x', 'apply.md')]: APPLY,
  });
  seed(r, armed(['add-x']));
  assert.equal(await call(r, prompt('/anything')), null, 'a prompt does not deliver it');
  assert.equal(await call(r, skill('openspec-verify-change')), null, 'a skill does not deliver it');
  assert.equal(existsSync(ledgerPath(r)), false, 'no moment writes the ledger');
  const out = await call(r, turnEnd());
  assert.ok(out?.block, 'the stop reminder does deliver it');
  assert.ok(out.block.includes(STOP_TEXT));
});

test('a session lock taken over before the write rejects at turn end', async () => {
  const r = await stopRepo();
  const before = readFileSync(sessionPath(r), 'utf8');
  const path = lockPath(r);
  // The seam still runs the real withSession; the takeover lands exactly between its read and its
  // write, so the handler sees the primitive's late-ownership rejection rather than a real race.
  const lost = createRuleEngineHandler({
    plugins: PLUGINS,
    withSession: (dir: any, fn: any, options: any) =>
      withSession(
        dir,
        (state, locked) => {
          const result = fn(state, locked);
          renameSync(path, `${path}.taken`);
          writeFileSync(path, JSON.stringify({ token: 'other', pid: process.pid, at: Date.now() }));
          return result;
        },
        options,
      ),
  });
  try {
    await assert.rejects(
      async () => await lost.handle(structuredClone(turnEnd()), context(r)),
      (error: any) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, 'the session lock could not be won in time');
        return true;
      },
      'a block whose record was not written is not returned',
    );
    assert.equal(readFileSync(sessionPath(r), 'utf8'), before, 'no record is written');
  } finally {
    rmSync(path, { force: true });
    rmSync(`${path}.taken`, { force: true });
  }
  assert.ok((await call(r, turnEnd()))?.block, 'the phase still blocks once the lock is free');
});

// Each of these drives a 1 s lock window on the fake clock, on its own fixture, so they run side by side.
describe('session lock windows', { concurrency: true }, () => {
  // The release's own window from the moment it is called (the handler's `RELEASE_MS`).
  const RELEASE_WINDOW_MS = 1000;

  test('a release held past its own window keeps the record', { timeout: HANG_GUARD_MS }, async () => {
    const r = await stopRepo();
    const clock = fakeClock(Date.now());
    const handler = createRuleEngineHandler({ clock, plugins: PLUGINS });
    const first = (await handler.handle(structuredClone(turnEnd()), context(r))) as any;
    assert.ok(first?.block);
    assert.equal(stored(r).stops.length, 1);
    // The release's queue turn starts behind a session lock held past its 1 s window. It must give up
    // and resolve without waiting for the holder to leave.
    const held = await holdLock(sessionDirOf(r));
    try {
      let settled = false;
      const released = first.release().then(() => {
        settled = true;
      });
      await untilPending(clock, 2);
      // The turn end's spent retry sleep is still registered, plus the release's own retry sleep:
      // the release is waiting for its queue turn.
      assert.equal(settled, false, 'the release waits out its own window');
      await clock.advance(RELEASE_WINDOW_MS - 1);
      assert.equal(settled, false, 'the release has not given up before its window passes');
      await clock.advance(1);
      await released;
      assert.equal(settled, true, 'release resolves without waiting for the holder to leave');
      assert.equal(stored(r).stops.length, 1, 'a release that missed its window keeps the record');
    } finally {
      await held.release();
    }
    assert.equal(stored(r).stops.length, 1, 'the record stays after the holder leaves too');
  });

  test('lost session lock at turn end', async () => {
    const r = await stopRepo();
    const before = readFileSync(sessionPath(r), 'utf8');
    const held = lockPath(r);
    writeFileSync(held, JSON.stringify({ token: 'held', pid: process.pid, at: Date.now() }));
    try {
      await assert.rejects(call(r, turnEnd()), (error: any) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, 'the session lock could not be won in time');
        return true;
      });
      assert.equal(readFileSync(sessionPath(r), 'utf8'), before, 'no record is written');
    } finally {
      rmSync(held, { force: true });
    }
    assert.ok((await call(r, turnEnd()))?.block, 'the retry blocks once the lock is free');
  });
});

// ---- the writable-child guard in the handler (design D6b; spec "Calls that start a child: other
// calls", "Undo after a gate deny", "Guard fails open") ---------------------------------------------

const WRITER_CMD = 'claude -p f --permission-mode acceptEdits';
const REVIEW_CMD = 'claude -p r --permission-mode plan';
const GATE_TEXT = 'Gate body.';
const GATE_RULE = RULE('gates: ["claude", "git status"]', `${GATE_TEXT}\n`);
const REQUIRES_RULE = RULE('gates: ["claude"]\nrequires: ["verify-pass"]', `${GATE_TEXT}\n`);
const STILL_RUNNING =
  /^superspec-guards: writer Agent started \d\d:\d\d:\d\d \(\dm\d\ds ago\) is still running in this session/;

const child = (over: Record<string, any> = {}) => ({
  callId: 'c0',
  role: 'writer',
  tool: 'Agent',
  starter: 'main',
  startedAt: Date.now() - 1000,
  ...over,
});
const childrenIn = (r: any) => stored(r).plugins[GUARDS]?.children ?? [];

// A handler over the real session lock that counts its calls.
function spied() {
  let count = 0;
  const handler = createRuleEngineHandler({
    plugins: PLUGINS,
    withSession: (dir: any, fn: any, options: any) => {
      count++;
      return withSession(dir, fn, options);
    },
  });
  return {
    run: (r: any, event: any, ctx: any = context(r)) => handler.handle(structuredClone(event), ctx),
    calls: () => count,
  };
}

const toolCall = (type: string, name: string, kind: string, input: any, callId: string, extra: any = {}): any => ({
  type,
  host: 'claude-code',
  tool: { name, kind, input, callId },
  ...(kind === 'shell' ? { command: input.command } : {}),
  ...extra,
});
const agent = (type: string, callId: string, extra: any = {}) =>
  toolCall(type, 'Agent', 'other', { subagent_type: 'general-purpose', prompt: 'p' }, callId, extra);
const bash = (type: string, command: string, callId: string, extra: any = {}) =>
  toolCall(type, 'Bash', 'shell', { command }, callId, extra);

describe('writable-child guard', () => {
  test('an unrelated other call returns null and takes no lock', async () => {
    const r = await repo();
    seed(r, withGuards({ children: [child()] }));
    const { run, calls } = spied();
    for (const type of ['tool.before', 'tool.after']) {
      const event = toolCall(type, 'mcp__x__y', 'other', {}, 'm1', type === 'tool.after' ? { ok: true } : {});
      assert.equal(await run(r, event), null, type);
    }
    assert.equal(calls(), 0, 'the session lock is never taken');
  });

  test('a writer Agent while a writer is open is denied', async () => {
    const r = await repo();
    seed(r, withGuards({ children: [child()] }));
    const out = await call(r, agent('tool.before', 'c1'));
    assert.match(out?.deny ?? '', STILL_RUNNING);
    assert.equal(childrenIn(r).length, 1, 'the denied start is not recorded');
  });

  test('a guard deny on a gated shell call is returned and the gates are never reached', async () => {
    const r = await repo({ '.agents/hooked-rules/gate.md': REQUIRES_RULE });
    seed(r, withGuards({ children: [child()] }));
    let proofs = 0;
    const ctx = {
      ...context(r),
      proof: async () => {
        proofs++;
        return 'verify failed';
      },
    };
    const out = await h.handle(structuredClone(bash('tool.before', WRITER_CMD, 'c1')), ctx);
    assert.match((out as any)?.deny ?? '', /^superspec-guards: writer Agent started .* another writable child\./);
    assert.equal(proofs, 0, 'no proof is resolved');
    assert.equal(existsSync(ledgerPath(r)), false, 'the gates do not run');
  });

  test("a writer's failed tool.after closes its entry", async () => {
    const r = await repo();
    seed(r, withGuards({ children: [child({ callId: 'c1' })] }));
    const out = await call(r, agent('tool.after', 'c1', { ok: false, launch: { background: false } }));
    assert.equal(out, null);
    assert.deepEqual(childrenIn(r), []);
  });

  test('a recorded review that a requires gate denies leaves no entry', async () => {
    const r = await repo({ '.agents/hooked-rules/gate.md': REQUIRES_RULE });
    seed(r, empty());
    const ctx = { ...context(r), proof: async () => 'verify failed' };
    const out = await h.handle(structuredClone(bash('tool.before', REVIEW_CMD, 'c1')), ctx);
    assert.ok(out !== null && 'deny' in (out as any), 'the gate denies');
    assert.ok((out as any).deny.includes(GATE_TEXT), "the gate's deny is returned");
    assert.deepEqual(childrenIn(r), [], 'the entry is undone');
  });

  test('a root prompt with finishedIds closes the named entry', async () => {
    const r = await repo();
    seed(r, withGuards({ children: [child({ id: 'a1', background: true })] }));
    assert.equal(await call(r, { ...prompt('next'), host: 'claude-code', finishedIds: ['a1'] }), null);
    assert.deepEqual(childrenIn(r), []);
  });

  test('a git status carrying finishedIds closes the entry and still reaches the gates', async () => {
    const r = await repo({ '.agents/hooked-rules/gate.md': GATE_RULE });
    seed(r, withGuards({ children: [child({ id: 'a1', background: true })] }));
    const out = await call(r, bash('tool.before', 'git status', 'g1', { finishedIds: ['a1'] }));
    assert.ok((out as any)?.deny?.includes(GATE_TEXT), 'the deny-once gate denies');
    assert.deepEqual(childrenIn(r), []);
  });

  test('a root session start clears the entries and returns the report unchanged', async () => {
    const r = await repo({ '.agents/hooked-rules/bad.md': 'no frontmatter\n' });
    seed(r, withGuards({ children: [child()] }));
    const out = await call(r, { type: 'session.start', host: 'claude-code', afterCompact: false });
    assert.match(out?.context ?? '', /^rule-engine: 1 issue found; fix it so the rules deliver again:/);
    assert.deepEqual(childrenIn(r), []);
  });

  test('a root turn end closes a foreground entry and still blocks', async () => {
    const r = await stopRepo({ state: withGuards({ changes: ['add-x'], applied: true, children: [child()] }) });
    const out = await call(r, turnEnd());
    assert.ok(out?.block?.startsWith(stopLine('add-x')), 'the stop block is returned');
    assert.deepEqual(childrenIn(r), []);
  });
});

// ---- foreground subagents in a conductor run (spec "Foreground subagents in a conductor run: order
// and failure"; design D2) -----------------------------------------------------------

const CONDUCTOR = 'conductor-phase-open';
const CONDUCTOR_CONFIG = { stops: [CONDUCTOR] };
const FOREGROUND_MARK = { launchKey: 'o/r#38 attempt 1', phase: 'implement', handoff: null };
const markPath = (r: any) => join(r.dir, '.git', 'agent-harness', 'conductor-run.json');

// The mark a conductor-started task thread writes in its checkout's own git directory.
function foregroundMark(r: any, mark: any = FOREGROUND_MARK) {
  mkdirSync(dirname(markPath(r)), { recursive: true });
  writeFileSync(markPath(r), JSON.stringify(mark));
}

const foregroundAgent = (input: any, callId: string): any =>
  toolCall('tool.before', 'Agent', 'other', { subagent_type: 'general-purpose', prompt: 'p', ...input }, callId);

describe('foreground subagents in a conductor run', () => {
  test('a background Agent is denied before the guard records it, and the foreground retry starts', async () => {
    const r = await repo();
    foregroundMark(r);
    const out = await call(r, agent('tool.before', 'c1'), { config: CONDUCTOR_CONFIG });
    assert.deepEqual(out, { deny: FOREGROUND_DENY });
    assert.equal(existsSync(sessionPath(r)), false, 'a denied call writes no session file');
    const retry = foregroundAgent({ run_in_background: false }, 'c2');
    assert.equal(await call(r, retry, { config: CONDUCTOR_CONFIG }), null);
    assert.deepEqual(
      childrenIn(r).map((entry: any) => entry.callId),
      ['c2'],
      'the foreground retry is recorded',
    );
  });

  test('a denied call ignores a missing or empty call id', async () => {
    const r = await repo();
    foregroundMark(r);
    for (const callId of ['', undefined]) {
      const event = foregroundAgent({}, 'c1');
      if (callId === undefined) delete event.tool.callId;
      else event.tool.callId = callId;
      assert.deepEqual(await call(r, event, { config: CONDUCTOR_CONFIG }), { deny: FOREGROUND_DENY });
    }
  });
});

describe('foreground subagents in a conductor run: completion ids and failures', () => {
  test('a denied call still applies finished ids', async () => {
    const r = await repo();
    foregroundMark(r);
    seed(r, withGuards({ children: [child({ callId: 'c0', id: 'a1', background: true })] }));
    const out = await call(r, agent('tool.before', 'c1', { finishedIds: ['a1'] }), {
      config: CONDUCTOR_CONFIG,
    });
    assert.deepEqual(out, { deny: FOREGROUND_DENY });
    assert.deepEqual(childrenIn(r), [], 'the completion notice closes the entry');
    const retry = foregroundAgent({ run_in_background: false }, 'c2');
    assert.equal(await call(r, retry, { config: CONDUCTOR_CONFIG }), null);
  });

  test('a background Explore is denied and its foreground retry passes unrecorded while a writer is open', async () => {
    const r = await repo();
    foregroundMark(r);
    seed(r, withGuards({ children: [child({ callId: 'c0' })] }));
    const explore = (input: any, callId: string): any =>
      toolCall('tool.before', 'Agent', 'other', { subagent_type: 'Explore', prompt: 'p', ...input }, callId);
    assert.deepEqual(await call(r, explore({}, 'c1'), { config: CONDUCTOR_CONFIG }), { deny: FOREGROUND_DENY });
    assert.equal(await call(r, explore({ run_in_background: false }, 'c2'), { config: CONDUCTOR_CONFIG }), null);
    assert.deepEqual(
      childrenIn(r).map((entry: any) => entry.callId),
      ['c0'],
      'a search records nothing',
    );
  });

  test('a denied call still marks waiting ids', async () => {
    const r = await repo();
    foregroundMark(r);
    seed(r, withGuards({ children: [child({ callId: 'c0', id: 'a2', background: true })] }));
    const out = await call(r, agent('tool.before', 'c1', { waitingIds: ['a2'] }), { config: CONDUCTOR_CONFIG });
    assert.deepEqual(out, { deny: FOREGROUND_DENY });
    assert.equal(
      childrenIn(r).find((entry: any) => entry.callId === 'c0')?.waiting,
      true,
      'the interim notice marks the entry waiting',
    );
  });

  test('a failed session update still returns the deny', async () => {
    const r = await repo();
    foregroundMark(r);
    seed(r, withGuards({ children: [child({ callId: 'c0', id: 'a1', background: true })] }));
    let updates = 0;
    const handler = createRuleEngineHandler({
      plugins: PLUGINS,
      withSession: () => {
        updates += 1;
        throw new Error('locked');
      },
    });
    const before = readFileSync(sessionPath(r), 'utf8');
    const out = await handler.handle(structuredClone(agent('tool.before', 'c1', { finishedIds: ['a1'] })), {
      ...context(r, { config: CONDUCTOR_CONFIG }),
    });
    assert.deepEqual(out, { deny: FOREGROUND_DENY });
    assert.equal(updates, 1, 'the guard update was attempted');
    assert.equal(readFileSync(sessionPath(r), 'utf8'), before, 'the session file is unchanged');
  });

  test('a SendMessage continuation gets no foreground deny and the guard still decides it', async () => {
    const r = await repo();
    foregroundMark(r);
    seed(
      r,
      withGuards({
        known: [{ callId: 'c1', role: 'writer', id: 'a1' }],
        children: [child({ callId: 'r1', role: 'review' })],
      }),
    );
    const out = await call(r, toolCall('tool.before', 'SendMessage', 'other', { to: 'a1', message: 'go on' }, 'c3'), {
      config: CONDUCTOR_CONFIG,
    });
    assert.match(out?.deny ?? '', /^superspec-guards: review Agent started .* another writable child\./);
    assert.notEqual(out?.deny, FOREGROUND_DENY);
  });
});

// ---- protected paths (spec "Denial of an edit of a protected path") ------------------------------

const PROTECT_RULE = RULE('skills: ["setup"]\nprotects: [".agents/harness/"]');
const PROTECTED = '.agents/harness/lock.json';

const edit = (files: string[] | undefined, callId: string): any =>
  toolCall('tool.before', 'Edit', 'edit', {}, callId, { files });

const protectedRepo = (files: Record<string, string> = {}) =>
  repo({ '.agents/hooked-rules/keep.md': PROTECT_RULE, ...files });

describe('protected paths', () => {
  test('every edit of a protected path is denied, without state', async () => {
    const r = await protectedRepo();
    for (const [callId, opts] of [['c1'], ['c2'], ['c3', { agentId: 'sub' }]] as const) {
      const out = await call(r, edit([PROTECTED], callId), opts ?? {});
      assert.ok(out?.deny?.includes(PROTECTED), callId);
    }
    for (const path of [ledgerPath(r), ledgerPath(r, 'sub'), sessionPath(r)]) assert.equal(existsSync(path), false);
  });

  test('a rule delivered at its skill still denies', async () => {
    const r = await protectedRepo();
    assert.ok((await call(r, skill('setup')))?.context, 'the skill delivers the rule');
    assert.ok((await call(r, edit([PROTECTED], 'c1')))?.deny);
  });

  test('an edit without protected files passes', async () => {
    const r = await protectedRepo();
    for (const files of [['src/a.ts'], [], undefined]) assert.equal(await call(r, edit(files, 'c1')), null);
  });

  test('a shell write is not denied', async () => {
    const r = await protectedRepo();
    assert.equal(await call(r, bash('tool.before', `sed -i s/a/b/ ${PROTECTED}`, 'c1')), null);
  });

  test('an invalid rule leaves the others in force', async () => {
    const r = await protectedRepo({ '.agents/hooked-rules/bad.md': 'no frontmatter\n' });
    assert.ok((await call(r, edit([PROTECTED], 'c1')))?.deny);
  });
});
