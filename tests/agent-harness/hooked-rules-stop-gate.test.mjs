// The turn-end stop reminder (spec "Once-per-phase block at turn end", "Stop block text and
// record", "Undelivered block is not recorded", "Coexists with other turn-end blocks"): the main
// context of an armed session blocks once per pending finalize phase, the block is the stop line
// plus the capped rule texts, the phase is recorded under the session lock, and the block's
// `release` removes that record so an undelivered block blocks again. The handler never marks the
// stop rules delivered and never takes the ledger lock in this path.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS, linkedWorktree, tempRepo } from './helpers.mjs';

const lib = (file) => import(pathToFileURL(join(ASSETS.hookedRules, 'lib', file)).href);
const { STOP_LINE, stopText, CONTEXT_CAP } = await lib('deliver.mjs');
const { sessionDir, SESSION_FILE, withSession } = await lib('session.mjs');
const { holdLock } = await lib('ledger.mjs');
const { StopError } = await lib('stops.mjs');
const { createRuntime } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'runtime.mjs')).href);
const handlerMod = await import(pathToFileURL(join(ASSETS.hookedRules, 'handler.mjs')).href);
const { createHookedRulesHandler } = handlerMod;
const h = handlerMod.default;

const STOPPED = 'superspec-finalize-pending';
const CONFIG = { stops: [STOPPED] };
const STOP_TEXT = 'Finalize before you stop.';

// The stop line and text cap the spec requires, pinned as literals so a change to the production
// exports fails the tests rather than moving the expectations with it.
const LIMIT = 9000;
const stopLine = (name) =>
  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to ask the user, or the user told you to stop, say which and end your turn; the next stop is not blocked.`;

const cleanups = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const STOP_RULE = RULE(
  ['stops: ["superspec-finalize-pending"]', 'skills: ["openspec-verify-change"]'].join('\n'),
  `${STOP_TEXT}\n`,
);
const STOP_ONLY = RULE('stops: ["superspec-finalize-pending"]', `${STOP_TEXT}\n`);
const APPLY = '# Apply\n\n**Iteration**: 1\n';
const PASS = '# Verify\n\n**Iteration**: 1\n\n- [x] ✅ PASS\n';
const changePath = (...parts) => join('openspec', 'changes', ...parts);

async function repo(files = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const stateDirOf = (r, agent = 'main') => join(r.dir, '.state', agent);
const sessionDirOf = (r) => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });
const sessionPath = (r) => join(sessionDirOf(r), SESSION_FILE);
const ledgerPath = (r, agent = 'main') => join(stateDirOf(r, agent), 'ledger.json');
const lockPath = (r) => join(sessionDirOf(r), 'ledger.lock');
const stored = (r) => JSON.parse(readFileSync(sessionPath(r), 'utf8'));
const storedLedger = (r, agent = 'main') => JSON.parse(readFileSync(ledgerPath(r, agent), 'utf8'));
const empty = () => ({ version: 1, changes: [], applied: false, stops: [] });

// An armed session, as arming and the `openspec --change` calls would have left it.
function seed(r, state) {
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), JSON.stringify(state));
}

/**
 * A repo with the predicate switched on in the context, a stop rule, `add-x` pending, and an armed
 * session that holds `add-x`.
 * @param {{ changes?: string[], files?: Record<string, string>, state?: any }} [opts]
 */
async function stopRepo({ changes = ['add-x'], files = {}, state } = {}) {
  const r = await repo({
    '.agents/hooked-rules/z-stop.md': STOP_RULE,
    [changePath('add-x', 'apply.md')]: APPLY,
    ...files,
  });
  seed(r, state ?? { ...empty(), changes, applied: true });
  return r;
}

/** @typedef {{ agentId?: string, deadline?: number, signal?: AbortSignal, config?: Record<string, any> }} ContextOptions */

/** @param {any} r @param {ContextOptions} [opts] */
function context(r, { agentId = 'main', deadline = Date.now() + 20000, signal, config = CONFIG } = {}) {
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
  };
}

/** @param {any} r @param {any} event @param {ContextOptions} [opts] */
const call = (r, event, opts) => h.handle(structuredClone(event), context(r, opts));

const turnEnd = (background = 0) => ({ type: 'turn.end', host: 'claude-code', background });
const skill = (name) => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
});
const prompt = (text) => ({ type: 'prompt', host: 'opencode', prompt: text });
const shellAfter = (command) => ({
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
  assert.equal(stops[0].change, 'add-x');
  assert.equal(stops[0].iteration, 1);
  assert.equal(stops[0].verify, 'none');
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
  assert.deepEqual(
    stops.map(({ iteration, verify }) => ({ iteration, verify })),
    [
      { iteration: 1, verify: 'none' },
      { iteration: 1, verify: 'pass' },
    ],
  );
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
  seed(r, { ...empty(), changes: ['add-x'], applied: true });
  assert.equal(await call(r, turnEnd(), { config: {} }), null);
  assert.deepEqual(stored(r).stops, []);
});

test('release re-arms', async () => {
  const r = await stopRepo();
  const first = await call(r, turnEnd());
  assert.ok(first?.block);
  assert.equal(stored(r).stops.length, 1);
  await first.release();
  assert.deepEqual(stored(r).stops, [], 'the release removes the record');
  const second = await call(r, turnEnd());
  assert.ok(second?.block, 'the same phase blocks again');
  assert.ok(second.block.startsWith(stopLine('add-x')));
});

test('release after the deadline', async () => {
  const r = await stopRepo();
  const controller = new AbortController();
  const ctx = context(r, { deadline: Date.now() + 20000, signal: controller.signal });
  const first = await h.handle(structuredClone(turnEnd()), ctx);
  assert.ok(first?.block, 'the block is obtained while the event is live');
  ctx.deadline = Date.now() - 1;
  controller.abort(new Error('deadline'));
  await new Promise((resolve) => setTimeout(resolve, 100));
  await first.release();
  assert.deepEqual(stored(r).stops, [], 'the release is not bounded by the event deadline');
});

test('a release held past its own window keeps the record', async () => {
  const r = await stopRepo();
  const first = await call(r, turnEnd());
  assert.ok(first?.block);
  assert.equal(stored(r).stops.length, 1);
  // The release's queue turn starts behind a session lock held past its 1 s window. It must give up
  // and resolve without waiting for the holder to leave.
  const held = await holdLock(sessionDirOf(r));
  try {
    const start = Date.now();
    let settled = false;
    const released = first.release().then(() => {
      settled = true;
    });
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, 1400);
    });
    await Promise.race([released, timeout]);
    clearTimeout(timer);
    const elapsed = Date.now() - start;
    assert.equal(settled, true, 'release resolves without waiting for the holder to leave');
    assert.ok(elapsed < 1400, `release resolved in its own window (${elapsed} ms)`);
    assert.equal(stored(r).stops.length, 1, 'a release that missed its window keeps the record');
    await released;
  } finally {
    await held.release();
  }
  assert.equal(stored(r).stops.length, 1, 'the record stays after the holder leaves too');
});

test('an expired turn end passes without a block', async () => {
  const r = await stopRepo();
  const held = await holdLock(sessionDirOf(r));
  try {
    const late = call(r, turnEnd(), { deadline: Date.now() + 50 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    await held.release();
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
    sha256: '0'.repeat(64),
    pointer: 'see AGENTS.md',
    skills: [],
    commands: [],
    gates: [],
    stops: [STOPPED],
    body: 'x'.repeat(LIMIT),
  };
  assert.equal(stopText([rule], 'add-x'), stopLine('add-x'), 'the block is the stop line alone');
  const line = stopLine('add-x');
  const room = LIMIT - Buffer.byteLength(line, 'utf8') - 2;
  const fits = { ...rule, name: 'fits.md', body: 'y'.repeat(room) };
  assert.equal(stopText([fits], 'add-x'), `${line}\n\n${'y'.repeat(room)}`, 'a rule that just fits is included');
  const over = { ...rule, name: 'over.md', body: 'y'.repeat(room + 1) };
  assert.equal(stopText([over], 'add-x'), line, 'the stop line and the blank line count against the cap');
});

test('two pending changes block one per turn end, in name order', async () => {
  const r = await repo({
    '.agents/hooked-rules/z-stop.md': STOP_RULE,
    [changePath('b-change', 'apply.md')]: APPLY,
    [changePath('a-change', 'apply.md')]: APPLY,
  });
  seed(r, { ...empty(), changes: ['b-change', 'a-change'], applied: true });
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
    change: `c${String(i).padStart(2, '0')}`,
    iteration: 1,
    verify: 'none',
    id: `id-${i}`,
  }));
  const r = await stopRepo({ state: { ...empty(), changes: ['add-x'], applied: true, stops: records } });
  const out = await call(r, turnEnd());
  assert.ok(out?.block);
  const { stops } = stored(r);
  assert.equal(stops.length, 40, 'the write keeps 40 records');
  assert.equal(
    stops.some((record) => record.id === 'id-0'),
    false,
    'the oldest record is dropped',
  );
  assert.equal(stops[0].id, 'id-1', 'the rest keep their order');
  assert.equal(stops.at(-1).change, 'add-x', 'the new record is the newest');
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
  seed(r, { ...empty(), changes: ['add-x'], applied: true });
  mkdirSync(join(r.dir, changePath('add-x', 'apply.md')), { recursive: true });
  await assert.rejects(call(r, turnEnd()), (error) => {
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
  seed(r, { ...empty(), changes: ['add-x'], applied: true });
  assert.equal(await call(r, prompt('/anything')), null, 'a prompt does not deliver it');
  assert.equal(await call(r, skill('openspec-verify-change')), null, 'a skill does not deliver it');
  assert.equal(existsSync(ledgerPath(r)), false, 'no moment writes the ledger');
  const out = await call(r, turnEnd());
  assert.ok(out?.block, 'the stop reminder does deliver it');
  assert.ok(out.block.includes(STOP_TEXT));
});

test('lost session lock at turn end', async () => {
  const r = await stopRepo();
  const before = readFileSync(sessionPath(r), 'utf8');
  const held = lockPath(r);
  writeFileSync(held, JSON.stringify({ token: 'held', pid: process.pid, at: Date.now() }));
  try {
    await assert.rejects(call(r, turnEnd()), (error) => {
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

test('a session lock taken over before the write rejects at turn end', async () => {
  const r = await stopRepo();
  const before = readFileSync(sessionPath(r), 'utf8');
  const path = lockPath(r);
  // The seam still runs the real withSession; the takeover lands exactly between its read and its
  // write, so the handler sees the primitive's late-ownership rejection rather than a real race.
  const lost = createHookedRulesHandler({
    withSession: (dir, fn, options) =>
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
      lost.handle(structuredClone(turnEnd()), context(r)),
      (error) => {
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

// ---- the session follows the repository across worktrees ----------------------------------------

test("an apply in a linked worktree arms the main checkout's turn end", async () => {
  const main = await repo({
    '.agents/harness.json': JSON.stringify({ 'hooked-rules': CONFIG }),
    '.agents/hooked-rules/z-stop.md': STOP_RULE,
    [changePath('add-x', 'apply.md')]: APPLY,
  });
  const wt = await linkedWorktree(main);
  cleanups.push(wt.cleanup);
  const at = (root) => createRuntime({ repoRoot: root, host: 'claude-code', handlers: [h] });

  const child = at(wt.dir);
  await child.dispatch(structuredClone(skill('openspec-apply-change')), { sessionId: 's1', agentId: 'sub' });
  await child.dispatch(structuredClone(shellAfter('openspec status --change add-x')), {
    sessionId: 's1',
    agentId: 'sub',
  });

  // The session is the repository's, not the worktree checkout's.
  const sessions = join('agent-harness', 'hooked-rules', 'sessions', 'claude-code-s1');
  assert.ok(existsSync(join(main.dir, '.git', sessions, SESSION_FILE)), 'the session sits in the common Git directory');
  assert.equal(
    existsSync(join(wt.git('rev-parse', '--absolute-git-dir').trim(), sessions, SESSION_FILE)),
    false,
    'the linked checkout keeps no session of its own',
  );

  const out = await at(main.dir).dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
  assert.ok(typeof out.block === 'string', 'the main checkout blocks on the armed session');
  assert.ok(out.block.startsWith(stopLine('add-x')), out.block);
  assert.ok(out.block.includes(STOP_TEXT));
});
