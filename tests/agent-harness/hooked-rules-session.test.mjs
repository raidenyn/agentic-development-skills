// The session-wide state (spec "Session state", "Session change set", "Arming by the apply skill"):
// one `session.json` in the session directory, the parent of the agent state directories, holding the
// change set and the apply flag that the turn end reads. The recording is pure; the handler records at
// a successful `openspec` call and at an apply skill invocation, under the session lock.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS, tempRepo } from './helpers.mjs';

const lib = (file) => import(pathToFileURL(join(ASSETS.hookedRules, 'lib', file)).href);
const { recordSession, readSession, sessionDir, withSession, SESSION_FILE } = await lib('session.mjs');
const { holdLock } = await lib('ledger.mjs');
const { default: h } = await import(pathToFileURL(join(ASSETS.hookedRules, 'handler.mjs')).href);

const cleanups = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const empty = () => ({ version: 1, changes: [], applied: false, stops: [] });

async function repo(files = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const stateDirOf = (r, agent = 'main') => join(r.dir, '.state', agent);
// The session file and its lock live in the Git-common session directory, not a checkout's state dir.
const sessionDirOf = (r) => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });
const sessionPath = (r) => join(sessionDirOf(r), SESSION_FILE);
const ledgerPath = (r, agent = 'main') => join(stateDirOf(r, agent), 'ledger.json');
const stored = (r) => JSON.parse(readFileSync(sessionPath(r), 'utf8'));
const sessionOf = (r) => readSession(sessionDirOf(r));
// The session lock is the ledger's lock primitive, taken in the session directory.
const sessionLock = (r) => join(sessionDirOf(r), 'ledger.lock');

/** @typedef {{ agentId?: string, deadline?: number, signal?: AbortSignal, config?: Record<string, any> }} ContextOptions */

/** @param {any} r @param {ContextOptions} [opts] */
function context(r, { agentId = 'main', deadline = Date.now() + 20000, signal, config = {} } = {}) {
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

/** @param {any} handler @param {any} r @param {any} event @param {ContextOptions} [opts] */
const call = (handler, r, event, opts) => handler.handle(structuredClone(event), context(r, opts));

const shellAfter = (command, ok = true) => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ok,
});
const skill = (name) => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
});
const read = (name) => ({
  type: 'tool.after',
  host: 'opencode',
  tool: { name: 'read', kind: 'read', input: {} },
  skill: name,
  skillVia: 'read',
  ok: true,
});
const prompt = (text) => ({ type: 'prompt', host: 'opencode', prompt: text });
const compact = () => ({ type: 'compact', host: 'claude-code' });

// ---- recordSession ------------------------------------------------------------------------------

test('a successful openspec command records each --change name, quoted or not', () => {
  const state = empty();
  const first = recordSession(state, shellAfter('openspec status --change "add-x" --json'));
  assert.deepEqual(first.changes, ['add-x']);
  assert.equal(first.applied, false);
  assert.deepEqual(state, empty(), 'recordSession does not mutate its argument');

  const both = recordSession(
    recordSession(first, shellAfter("openspec status --change=add-y --change 'add-z'")),
    shellAfter('openspec list --change add-w'),
  );
  assert.deepEqual(both.changes, ['add-x', 'add-y', 'add-z', 'add-w']);
  assert.equal(recordSession(state, shellAfter('echo --change add-q')), state, 'no word openspec, no record');
});

test('a failed call or a prompt records no change', () => {
  const state = empty();
  assert.equal(recordSession(state, shellAfter('openspec status --change add-x', false)), state);
  assert.equal(recordSession(state, prompt('run openspec status --change add-x')), state);
});

test('a name is at most 64 characters and ends before any further name character', () => {
  const state = empty();
  const name = 'a'.repeat(64);
  assert.deepEqual(recordSession(state, shellAfter(`openspec status --change ${name}`)).changes, [name]);
  assert.equal(recordSession(state, shellAfter(`openspec status --change ${'a'.repeat(65)}`)), state);
  assert.equal(recordSession(state, shellAfter(`openspec status --change ${name}-more`)), state);
});

test('only the 20 newest changes are kept and a recorded name moves to the newest end', () => {
  let state = empty();
  for (let i = 0; i < 21; i += 1) state = recordSession(state, shellAfter(`openspec status --change n${i}`));
  assert.deepEqual(
    state.changes,
    Array.from({ length: 20 }, (_, i) => `n${i + 1}`),
    'the oldest name is dropped',
  );
  const moved = recordSession(state, shellAfter('openspec status --change n5'));
  assert.deepEqual(moved.changes.slice(0, 4), ['n1', 'n2', 'n3', 'n4']);
  assert.equal(moved.changes.length, 20);
  assert.equal(moved.changes.at(-1), 'n5', 'the repeat is the newest');
  assert.equal(moved.changes.includes('n0'), false);
  assert.equal(recordSession(moved, shellAfter('openspec status --change n5')), moved, 'already newest');
});

test('an event that restores the original order writes nothing', () => {
  const state = { ...empty(), changes: ['a', 'b'] };
  assert.equal(recordSession(state, shellAfter('openspec status --change a --change b')), state);
  assert.deepEqual(recordSession(state, shellAfter('openspec status --change b --change a')).changes, ['b', 'a']);
});

// ---- withSession --------------------------------------------------------------------------------

test('a second holdLock in one process waits its turn no longer than the lock wait', async () => {
  const r = await repo();
  const first = await holdLock(stateDirOf(r));
  assert.equal(first.locked, true);
  const start = Date.now();
  const second = await holdLock(stateDirOf(r));
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 900 && elapsed < 1400, `its queue wait is bounded at about 1 s (${elapsed} ms)`);
  assert.equal(second.locked, false, 'the queue turn could not start in time');
  await second.release();
  await first.release();
  const third = await holdLock(stateDirOf(r));
  assert.equal(third.locked, true, 'the next call acquires once the holder leaves');
  await third.release();
});

test('a throwing live releases its queue slot', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  await assert.rejects(
    holdLock(dir, {
      live: () => {
        throw new Error('boom');
      },
    }),
    /boom/,
  );
  const held = await holdLock(dir);
  assert.equal(held.locked, true, 'the queue is not stranded after the throw');
  await held.release();
});

test('a runtime lock that resolves late is released and the wait gives up', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const released = [];
  const deadline = Date.now() + 100;
  const lock = {
    async acquire() {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return {
        async release() {
          released.push('released');
        },
      };
    },
  };
  const start = Date.now();
  const held = await holdLock(dir, { live: () => Date.now() < deadline, lock });
  const elapsed = Date.now() - start;
  assert.equal(held.locked, false, 'the wait gives up at its window');
  assert.ok(elapsed < 200, `holdLock returned within the window (${elapsed} ms)`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(released, ['released'], 'the late handle is released');
});

test('a closed window sends no acquire after the retry sleep', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const realNow = Date.now;
  let now = 0;
  Date.now = () => now;
  try {
    const calls = [];
    let closeWindow;
    const windowClosed = new Promise((resolve) => {
      closeWindow = resolve;
    });
    const lock = {
      async acquire() {
        calls.push(now);
        if (calls.length === 1) {
          setTimeout(() => {
            now = 1100; // the 1 s window is now closed, while `live` stays true
            closeWindow();
          }, 5);
        }
        return null;
      },
    };
    const held = await holdLock(dir, { live: () => true, lock });
    await windowClosed;
    assert.equal(held.locked, false);
    assert.equal(calls.length, 1, 'no acquire is sent after the window closes');
  } finally {
    Date.now = realNow;
  }
});

test('a late rejecting runtime acquire does not leak an unhandled rejection', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const realNow = Date.now;
  let now = 0;
  Date.now = () => now;
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const lock = {
      acquire() {
        now = 2000; // the 1 s window closes before this acquire settles
        return new Promise((_resolve, reject) => setTimeout(() => reject(new Error('the event has ended')), 50));
      },
    };
    const held = await holdLock(dir, { live: () => true, lock });
    assert.equal(held.locked, false);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.deepEqual(unhandled, [], 'no unhandled rejection escapes');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    Date.now = realNow;
  }
});

test('withSession writes the state fn returns and hands back its value', async () => {
  const r = await repo();
  const value = await withSession(sessionDirOf(r), (state, locked) => {
    assert.equal(locked, true);
    return { state: { ...state, changes: ['add-x'] }, value: 'recorded' };
  });
  assert.equal(value, 'recorded');
  assert.deepEqual(stored(r).changes, ['add-x']);
});

test('two concurrent withSession calls do not lose an update', async () => {
  const r = await repo();
  const add = (name) =>
    withSession(sessionDirOf(r), (state) => ({ state: { ...state, changes: [...state.changes, name] }, value: name }));
  assert.deepEqual(await Promise.all([add('a'), add('b')]), ['a', 'b']);
  assert.deepEqual(stored(r).changes, ['a', 'b']);
});

test('withSession repairs a broken file even when fn returns the same state', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await withSession(sessionDirOf(r), (state) => ({ state, value: 'same' })), 'same');
  assert.deepEqual(stored(r), empty());
});

test('withSession on a lost lock calls fn unlocked and rejects without writing', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(sessionPath(r), seeded);
  const held = sessionLock(r);
  writeFileSync(held, JSON.stringify({ token: 'held', pid: process.pid, at: Date.now() }));
  try {
    let seen = null;
    await assert.rejects(
      withSession(sessionDirOf(r), (state, locked) => {
        seen = locked;
        return { state: { ...state, applied: true }, value: 'unlocked' };
      }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, 'the session lock could not be won in time');
        return true;
      },
      'a value whose state was not written is never returned',
    );
    assert.equal(seen, false, 'fn still runs, unlocked, so it can tell why nothing was written');
    assert.equal(readFileSync(sessionPath(r), 'utf8'), seeded, 'nothing is written');
  } finally {
    rmSync(held, { force: true });
  }
});

test('withSession rejects when its lock is taken over after it is won', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(sessionPath(r), seeded);
  const path = sessionLock(r);
  try {
    await assert.rejects(
      withSession(sessionDirOf(r), (state) => {
        // Another dispatch takes the lock over between this call's read and its write.
        renameSync(path, `${path}.taken`);
        writeFileSync(path, JSON.stringify({ token: 'other', pid: process.pid, at: Date.now() }));
        return { state: { ...state, applied: true }, value: 'lost' };
      }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, 'the session lock could not be won in time');
        return true;
      },
      'a value whose state was not written is never returned',
    );
    assert.equal(readFileSync(sessionPath(r), 'utf8'), seeded, 'nothing is written');
  } finally {
    rmSync(path, { force: true });
    rmSync(`${path}.taken`, { force: true });
  }
});

// ---- arming through the handler -----------------------------------------------------------------

test('a subagent apply call arms the whole session', async () => {
  const r = await repo();
  assert.equal(await call(h, r, skill('openspec-apply-change'), { agentId: 'sub' }), null);
  assert.equal(stored(r).applied, true);
  assert.equal(sessionOf(r).state.applied, true, 'the main context reads the same file');
  assert.equal(existsSync(ledgerPath(r, 'sub')), false, 'the unread event writes no ledger');
});

test('a namespaced apply call arms the session', async () => {
  const r = await repo();
  assert.equal(await call(h, r, skill('superspec:openspec-apply-change')), null);
  assert.equal(stored(r).applied, true);
});

test('a prompt arms the session and records no change', async () => {
  const r = await repo();
  assert.equal(await call(h, r, prompt('/openspec-apply-change add-x')), null);
  assert.deepEqual(stored(r), { ...empty(), applied: true });

  const namespaced = await repo();
  assert.equal(await call(h, namespaced, prompt('/superspec:openspec-apply-change')), null);
  assert.equal(stored(namespaced).applied, true);
});

test('a SKILL.md read does not arm the session', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(sessionPath(r), seeded);
  assert.equal(await call(h, r, read('openspec-apply-change')), null);
  assert.equal(readFileSync(sessionPath(r), 'utf8'), seeded, 'nothing is written');
  assert.equal(stored(r).applied, false);
});

// ---- recording through the handler --------------------------------------------------------------

test('a successful status call records the change through the handler', async () => {
  const r = await repo();
  assert.equal(await call(h, r, shellAfter('openspec status --change "add-x" --json')), null);
  assert.deepEqual(stored(r), { ...empty(), changes: ['add-x'] });
});

test('a broken session file is rewritten as valid JSON holding the change', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await call(h, r, shellAfter('openspec status --change add-x')), null);
  assert.deepEqual(stored(r), { ...empty(), changes: ['add-x'] });
});

test('a broken session file is repaired by an event that records nothing', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await call(h, r, shellAfter('ls')), null);
  assert.deepEqual(stored(r), empty());
});

test('a session file with a malformed change set is corrupt and is repaired', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const malformed = [
    { ...empty(), changes: ['add-x', 'add-x'] },
    { ...empty(), changes: ['Add-X'] },
    { ...empty(), changes: ['a'.repeat(65)] },
    { ...empty(), changes: Array.from({ length: 21 }, (_, i) => `n${i}`) },
  ];
  for (const state of malformed) {
    writeFileSync(sessionPath(r), JSON.stringify(state));
    assert.equal(readSession(sessionDirOf(r)).corrupt, true, `${JSON.stringify(state.changes)} is corrupt`);
    assert.equal(await call(h, r, shellAfter('ls')), null);
    assert.deepEqual(stored(r), empty(), 'the next event replaces it with valid state');
  }
});

test('a compaction leaves the session file byte-identical', async () => {
  const r = await repo();
  await call(h, r, skill('openspec-apply-change'));
  const before = readFileSync(sessionPath(r), 'utf8');
  await call(h, r, compact());
  assert.equal(readFileSync(sessionPath(r), 'utf8'), before);
  assert.equal(stored(r).applied, true, 'the arming survives the compaction');
});

test('an event that changes nothing writes no session file', async () => {
  const r = await repo();
  assert.equal(await call(h, r, shellAfter('ls')), null);
  assert.equal(existsSync(sessionPath(r)), false);
});

test('a lost session lock writes neither file and rejects, and the next call records both', async () => {
  const r = await repo({ '.agents/hooked-rules/apply.md': RULE('skills: ["openspec-apply-change"]', 'Apply.\n') });
  mkdirSync(sessionDirOf(r), { recursive: true });
  const session = JSON.stringify({ ...empty(), changes: ['keep-me'] });
  writeFileSync(sessionPath(r), session);
  mkdirSync(stateDirOf(r), { recursive: true });
  const ledger = JSON.stringify({ version: 1, generation: 0, entries: {}, reported: [] });
  writeFileSync(ledgerPath(r), ledger);
  const held = sessionLock(r);
  writeFileSync(held, JSON.stringify({ token: 'held', pid: process.pid, at: Date.now() }));
  try {
    await assert.rejects(call(h, r, skill('openspec-apply-change')), (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'the session lock could not be won in time');
      return true;
    });
    assert.equal(readFileSync(sessionPath(r), 'utf8'), session, 'the session is unchanged');
    assert.equal(readFileSync(ledgerPath(r), 'utf8'), ledger, 'the ledger is unchanged');
  } finally {
    rmSync(held, { force: true });
  }
  assert.deepEqual(await call(h, r, skill('openspec-apply-change')), { context: 'Apply.' });
  assert.equal(stored(r).applied, true);
  const recorded = JSON.parse(readFileSync(ledgerPath(r), 'utf8'));
  assert.equal(recorded.entries['apply.md'].state, 'delivered', 'the retry recorded the delivery');
  assert.equal(await call(h, r, skill('openspec-apply-change')), null, 'the rule is not delivered again');
});
