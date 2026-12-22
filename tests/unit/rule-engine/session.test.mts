// The session-wide state (spec "Session state", "Session change set", "Arming by the apply skill"):
// one `session.json` in the session directory, the parent of the agent state directories, holding the
// change set and the apply flag that the turn end reads. The recording is pure; the handler records at
// a successful `openspec` call and at an apply skill invocation, under the session lock.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fakeRepo } from '../../support/temp.mts';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { HANG_GUARD_MS } from '../../support/process.mts';

import { holdLock, WAIT_MS } from '../../../modules/rule-engine/src/rule-engine/lib/ledger.mts';
import {
  capStops,
  readSession,
  readSlot,
  sessionDir,
  SESSION_FILE,
  STOP_CAP,
  withSession,
  writeSession,
} from '../../../modules/rule-engine/src/rule-engine/lib/session.mts';
import {
  CHILD_CAP,
  emptyGuardState,
  parseGuardState,
  recordGuardState,
  tidy,
} from '../../../modules/superspec-guards/src/superspec-guards/lib/session.mts';
import { createRuleEngineHandler } from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { PLUGINS } from './plugin-set.mts';

const h = createRuleEngineHandler({ plugins: PLUGINS });
const cleanups: any = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

// A rule file: `---` frontmatter with a pointer, then a body.
const RULE = (frontmatter: any, body = 'Rule body.\n') => `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const empty = (): any => ({ version: 1, stops: [], plugins: {} });
const GUARDS = 'superspec-guards';
const PART = { empty: emptyGuardState, parse: parseGuardState, record: recordGuardState };
const withGuards = (slot: any = {}): any => ({
  ...empty(),
  plugins: { [GUARDS]: { changes: [], applied: false, ...slot } },
});

async function repo(files: Record<string, string> = {}) {
  const r = await fakeRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const stateDirOf = (r: any, agent = 'main') => join(r.dir, '.state', agent);
// The session file and its lock live in the Git-common session directory, not a checkout's state dir.
const sessionDirOf = (r: any) => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });
const sessionPath = (r: any) => join(sessionDirOf(r), SESSION_FILE);
const ledgerPath = (r: any, agent = 'main') => join(stateDirOf(r, agent), 'ledger.json');
const stored = (r: any) => JSON.parse(readFileSync(sessionPath(r), 'utf8'));
const sessionOf = (r: any) => readSession(sessionDirOf(r));
const guardOf = (r: any) => readSlot(PART, sessionOf(r).state, GUARDS).state;
// The session lock is the ledger's lock primitive, taken in the session directory.
const sessionLock = (r: any) => join(sessionDirOf(r), 'ledger.lock');

interface ContextOptions {
  agentId?: string;
  deadline?: number;
  signal?: AbortSignal;
  config?: Record<string, any>;
}

function context(
  r: any,
  { agentId = 'main', deadline = Date.now() + HANG_GUARD_MS, signal, config = {} }: ContextOptions = {},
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

const call = (handler: any, r: any, event: any, opts: any = {}): any =>
  handler.handle(structuredClone(event), context(r, opts));

const shellAfter = (command: any, ok = true): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ok,
});
const skill = (name: any): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
});
const read = (name: any) => ({
  type: 'tool.after',
  host: 'opencode',
  tool: { name: 'read', kind: 'read', input: {} },
  skill: name,
  skillVia: 'read',
  ok: true,
});
const prompt = (text: any): any => ({ type: 'prompt', host: 'opencode', prompt: text });
const compact = () => ({ type: 'compact', host: 'claude-code' });

// ---- recordGuardState ------------------------------------------------------------------------------

test('a successful openspec command records each --change name, quoted or not', () => {
  const state = emptyGuardState();
  const first = recordGuardState(state, shellAfter('openspec status --change "add-x" --json'));
  assert.deepEqual(first.changes, ['add-x']);
  assert.equal(first.applied, false);
  assert.deepEqual(state, emptyGuardState(), 'recordGuardState does not mutate its argument');

  const both = recordGuardState(
    recordGuardState(first, shellAfter("openspec status --change=add-y --change 'add-z'")),
    shellAfter('openspec list --change add-w'),
  );
  assert.deepEqual(both.changes, ['add-x', 'add-y', 'add-z', 'add-w']);
  assert.equal(recordGuardState(state, shellAfter('echo --change add-q')), state, 'no word openspec, no record');
});

test('a failed call or a prompt records no change', () => {
  const state = emptyGuardState();
  assert.equal(recordGuardState(state, shellAfter('openspec status --change add-x', false)), state);
  assert.equal(recordGuardState(state, prompt('run openspec status --change add-x')), state);
});

test('a name is at most 64 characters and ends before any further name character', () => {
  const state = emptyGuardState();
  const name = 'a'.repeat(64);
  assert.deepEqual(recordGuardState(state, shellAfter(`openspec status --change ${name}`)).changes, [name]);
  assert.equal(recordGuardState(state, shellAfter(`openspec status --change ${'a'.repeat(65)}`)), state);
  assert.equal(recordGuardState(state, shellAfter(`openspec status --change ${name}-more`)), state);
});

test('only the 20 newest changes are kept and a recorded name moves to the newest end', () => {
  let state = emptyGuardState();
  for (let i = 0; i < 21; i += 1) state = recordGuardState(state, shellAfter(`openspec status --change n${i}`));
  assert.deepEqual(
    state.changes,
    Array.from({ length: 20 }, (_, i) => `n${i + 1}`),
    'the oldest name is dropped',
  );
  const moved = recordGuardState(state, shellAfter('openspec status --change n5'));
  assert.deepEqual(moved.changes.slice(0, 4), ['n1', 'n2', 'n3', 'n4']);
  assert.equal(moved.changes.length, 20);
  assert.equal(moved.changes.at(-1), 'n5', 'the repeat is the newest');
  assert.equal(moved.changes.includes('n0'), false);
  assert.equal(recordGuardState(moved, shellAfter('openspec status --change n5')), moved, 'already newest');
});

test('an event that restores the original order writes nothing', () => {
  const state = { ...emptyGuardState(), changes: ['a', 'b'] };
  assert.equal(recordGuardState(state, shellAfter('openspec status --change a --change b')), state);
  assert.deepEqual(recordGuardState(state, shellAfter('openspec status --change b --change a')).changes, ['b', 'a']);
});

// ---- withSession --------------------------------------------------------------------------------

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

test('a closed window sends no acquire after the retry sleep', { timeout: HANG_GUARD_MS }, async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const clock = fakeClock(Date.now());
  const start = clock.now();
  // The 1 s window closes 5 ms into the retry sleep, so the loop must re-read the absolute end.
  let closed = false;
  const now = () => (closed ? start + WAIT_MS + 5 : clock.now());
  const calls: number[] = [];
  const lock: any = {
    async acquire() {
      calls.push(now());
      if (calls.length === 1) clock.setTimer(() => (closed = true), 5);
      return null;
    },
  };
  const held = await clock.run(
    holdLock(dir, { live: () => true, lock, clock: { now, setTimer: clock.setTimer, clearTimer: clock.clearTimer } }),
  );
  assert.equal(held.locked, false);
  assert.equal(calls.length, 1, 'no acquire is sent after the window closes');
});

test('a held lock is given up only after the lock wait', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const first = await holdLock(dir);
  const clock = fakeClock(Date.now());
  try {
    let settled = false;
    const waiting = holdLock(dir, { clock }).then((held) => {
      settled = true;
      return held;
    });
    // The second caller is on its retry sleep: the first still holds the lock and the queue turn.
    await untilPending(clock, 1);
    assert.equal(settled, false, 'the second caller waits while the first holds the lock');
    await clock.advance(WAIT_MS - 1);
    assert.equal(settled, false, 'the lock is given up only when the wait is over');
    await clock.advance(1);
    const second = await waiting;
    assert.equal(second.locked, false, 'the wait ends without the lock');
  } finally {
    await first.release();
  }
});

test('a late rejecting runtime acquire does not leak an unhandled rejection', async () => {
  const r = await repo();
  const dir = stateDirOf(r);
  const clock = fakeClock(Date.now());
  let closed = false;
  const unhandled: any = [];
  const onUnhandled = (reason: any) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const lock: any = {
      acquire() {
        closed = true; // the 1 s window closes before this acquire settles
        return new Promise((_resolve, reject) => clock.setTimer(() => reject(new Error('the event has ended')), 50));
      },
    };
    const held = await clock.run(holdLock(dir, { live: () => !closed, lock, clock }));
    assert.equal(held.locked, false);
    assert.deepEqual(unhandled, [], 'no unhandled rejection before the late acquire settles');
    await clock.advance(250);
    assert.deepEqual(unhandled, [], 'no unhandled rejection escapes');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('withSession writes the state fn returns and hands back its value', async () => {
  const r = await repo();
  const value = await withSession(sessionDirOf(r), (state, locked) => {
    assert.equal(locked, true);
    return { state: { ...state, plugins: { x: ['add-x'] } }, value: 'recorded' };
  });
  assert.equal(value, 'recorded');
  assert.deepEqual(stored(r).plugins, { x: ['add-x'] });
});

test('two concurrent withSession calls do not lose an update', async () => {
  const r = await repo();
  const add = (name: any) =>
    withSession(sessionDirOf(r), (state) => ({
      state: { ...state, plugins: { x: [...((state.plugins.x as string[]) ?? []), name] } },
      value: name,
    }));
  assert.deepEqual(await Promise.all([add('a'), add('b')]), ['a', 'b']);
  assert.deepEqual(stored(r).plugins, { x: ['a', 'b'] });
});

test('withSession repairs a broken file even when fn returns the same state', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await withSession(sessionDirOf(r), (state) => ({ state, value: 'same' })), 'same');
  assert.deepEqual(stored(r), empty());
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
  assert.equal(guardOf(r).applied, true, 'the main context reads the same file');
  assert.equal(existsSync(ledgerPath(r, 'sub')), false, 'the unread event writes no ledger');
});

test('a namespaced apply call arms the session', async () => {
  const r = await repo();
  assert.equal(await call(h, r, skill('superspec:openspec-apply-change')), null);
  assert.equal(guardOf(r).applied, true);
});

test('a prompt arms the session and records no change', async () => {
  const r = await repo();
  assert.equal(await call(h, r, prompt('/openspec-apply-change add-x')), null);
  assert.deepEqual(stored(r), withGuards({ applied: true }));

  const namespaced = await repo();
  assert.equal(await call(h, namespaced, prompt('/superspec:openspec-apply-change')), null);
  assert.equal(guardOf(namespaced).applied, true);
});

test('a SKILL.md read does not arm the session', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const seeded = JSON.stringify(empty());
  writeFileSync(sessionPath(r), seeded);
  assert.equal(await call(h, r, read('openspec-apply-change')), null);
  assert.equal(readFileSync(sessionPath(r), 'utf8'), seeded, 'nothing is written');
  assert.equal(guardOf(r).applied, false);
});

// ---- recording through the handler --------------------------------------------------------------

test('a successful status call records the change through the handler', async () => {
  const r = await repo();
  assert.equal(await call(h, r, shellAfter('openspec status --change "add-x" --json')), null);
  assert.deepEqual(stored(r), withGuards({ changes: ['add-x'] }));
});

test('a broken session file is rewritten as valid JSON holding the change', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await call(h, r, shellAfter('openspec status --change add-x')), null);
  assert.deepEqual(stored(r), withGuards({ changes: ['add-x'] }));
});

test('a broken session file is repaired by an event that records nothing', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  writeFileSync(sessionPath(r), '{');
  assert.equal(await call(h, r, shellAfter('ls')), null);
  assert.deepEqual(stored(r), empty());
});

test('a malformed change set empties that slot only, and the next change replaces it', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const malformed = [
    { changes: ['add-x', 'add-x'] },
    { changes: ['Add-X'] },
    { changes: ['a'.repeat(65)] },
    { changes: Array.from({ length: 21 }, (_, i) => `n${i}`) },
  ];
  for (const slot of malformed) {
    const file = { ...withGuards(slot), stops: [{ stop: 's', key: 'k', id: 'i' }] };
    file.plugins.other = { kept: true };
    writeFileSync(sessionPath(r), JSON.stringify(file));
    assert.equal(sessionOf(r).corrupt, false, 'the file stays valid');
    assert.deepEqual(guardOf(r), emptyGuardState(), `${JSON.stringify(slot.changes)} reads as empty`);
    assert.equal(await call(h, r, shellAfter('ls')), null);
    assert.deepEqual(stored(r), file, 'an event that records nothing repairs nothing');
    assert.equal(await call(h, r, shellAfter('openspec status --change add-x')), null);
    assert.deepEqual(stored(r), {
      ...file,
      plugins: { ...file.plugins, [GUARDS]: { changes: ['add-x'], applied: false } },
    });
  }
});

// ---- stop records -------------------------------------------------------------------------------

test('a bad stops value or entry is corrupt and the file is replaced whole', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const malformed = [
    { ...empty(), stops: {} },
    { ...empty(), stops: [{ stop: '', key: 'k', id: 'x' }] },
    { ...empty(), stops: [{ stop: 's', key: 7, id: 'x' }] },
    { ...empty(), stops: [{ stop: 's', key: 'k' }] },
    { version: 1, stops: [], plugins: [] },
  ];
  for (const state of malformed) {
    writeFileSync(sessionPath(r), JSON.stringify(state));
    assert.equal(sessionOf(r).corrupt, true, `${JSON.stringify(state)} is corrupt`);
  }
  assert.equal(await call(h, r, shellAfter('ls')), null);
  assert.deepEqual(stored(r), empty());
});

test('stop records and unknown slots round-trip through the session file', async () => {
  const r = await repo();
  mkdirSync(sessionDirOf(r), { recursive: true });
  const file = { ...empty(), stops: [{ stop: 's', key: 'k\0plan', id: 'a' }], plugins: { gone: [1] } };
  writeSession(sessionDirOf(r), file);
  assert.deepEqual(sessionOf(r), { state: file, corrupt: false });
});

test('the newest records of one stop are kept and another stop stays', () => {
  const other = { stop: 'b', key: 'k', id: 'other' };
  const many = Array.from({ length: STOP_CAP + 1 }, (_, i) => ({ stop: 'a', key: `k${i}`, id: `${i}` }));
  const kept = capStops([other, ...many]);
  assert.deepEqual(kept, [other, ...many.slice(1)]);
});

// ---- open child entries -------------------------------------------------------------------------

const child = (extra: any = {}) => ({
  callId: 'c1',
  role: 'writer',
  tool: 'Agent',
  starter: 'main',
  startedAt: 1,
  ...extra,
});
const guardState = (extra: any) => ({ changes: [], applied: false, ...extra });

test('valid children, known and ended parse as they are stored', () => {
  const lists = {
    children: [child({ background: true, id: 'a1', shell: false, continued: true, waiting: true })],
    known: [{ callId: 'c1', id: 'a1', role: 'writer' }, { role: 'review' }],
    ended: [
      { id: 'a1', by: 'turn' },
      { id: 'a2', by: 'notice' },
    ],
  };
  assert.deepEqual(parseGuardState(guardState(lists)), guardState(lists));
});

test('an invalid children, known or ended list is not parsed', () => {
  const many = (item: any) => Array.from({ length: CHILD_CAP + 1 }, () => item);
  const malformed = [
    { children: 'x' },
    { children: [child({ callId: 7 })] },
    { children: [child({ role: 'other' })] },
    { children: [child({ startedAt: 'now' })] },
    { children: [child({ waiting: 'yes' })] },
    { children: many(child()) },
    { known: {} },
    { known: [{ role: 'x' }] },
    { known: [{ role: 'writer', id: 3 }] },
    { known: many({ role: 'writer' }) },
    { ended: 'x' },
    { ended: [{ id: 'a', by: 'other' }] },
    { ended: [{ by: 'turn' }] },
    { ended: many({ id: 'a', by: 'turn' }) },
  ];
  for (const extra of malformed) {
    assert.equal(parseGuardState(guardState(extra)), null, `${JSON.stringify(extra).slice(0, 60)} is refused`);
  }
});

test('lists at the cap are valid', () => {
  const children = Array.from({ length: CHILD_CAP }, () => child());
  assert.notEqual(parseGuardState(guardState({ children })), null);
});

test('empty children, known and ended are dropped from a slot', () => {
  assert.deepEqual(tidy(guardState({ children: [], known: [], ended: [] }) as any), guardState({}));
});

test('recording a change name keeps open child entries', () => {
  const state: any = guardState({ children: [child()], known: [{ role: 'writer' }], ended: [{ id: 'a', by: 'turn' }] });
  const next = recordGuardState(state, shellAfter('openspec status --change add-x'));
  assert.deepEqual(next.changes, ['add-x']);
  assert.deepEqual(next.children, state.children);
  assert.deepEqual(next.known, state.known);
  assert.deepEqual(next.ended, state.ended);
});

test('a compaction leaves the session file byte-identical', async () => {
  const r = await repo();
  await call(h, r, skill('openspec-apply-change'));
  const before = readFileSync(sessionPath(r), 'utf8');
  await call(h, r, compact());
  assert.equal(readFileSync(sessionPath(r), 'utf8'), before);
  assert.equal(guardOf(r).applied, true, 'the arming survives the compaction');
});

test('an event that changes nothing writes no session file', async () => {
  const r = await repo();
  assert.equal(await call(h, r, shellAfter('ls')), null);
  assert.equal(existsSync(sessionPath(r)), false);
});

// These drive the lock windows on the fake clock, each on its own fixture, so they run side by side.
describe('lock windows', { concurrency: true }, () => {
  test('a runtime lock that resolves late is released and the wait gives up', { timeout: HANG_GUARD_MS }, async () => {
    const r = await repo();
    const dir = stateDirOf(r);
    const released: string[] = [];
    const clock = fakeClock(Date.now());
    const deadline = clock.now() + 100;
    const lock = {
      acquire() {
        // The handle lands well after the wait has given up at its 100 ms window.
        return new Promise<{ release(): Promise<void> }>((resolve) => {
          clock.setTimer(() => resolve({ release: async () => void released.push('released') }), 250);
        });
      },
    };
    const held = await clock.run(holdLock(dir, { live: () => clock.now() < deadline, lock, clock }));
    assert.equal(held.locked, false, 'the wait gives up at its window');
    assert.deepEqual(released, [], 'the late handle is not released before it arrives');
    // The last acquire the wait raced settles after the window closed; its handle is released.
    await clock.advance(230);
    assert.deepEqual(released, ['released'], 'the late handle is released');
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
    assert.equal(guardOf(r).applied, true);
    const recorded = JSON.parse(readFileSync(ledgerPath(r), 'utf8'));
    assert.equal(recorded.entries['apply.md'].state, 'delivered', 'the retry recorded the delivery');
    assert.equal(await call(h, r, skill('openspec-apply-change')), null, 'the rule is not delivered again');
  });
});

test('a session file of the old hooked-rules folder is not read and stays as it is', async () => {
  const r = await repo();
  const old = join(r.dir, '.git', 'agent-harness', 'hooked-rules', 'sessions', 'claude-code-s1', SESSION_FILE);
  mkdirSync(join(old, '..'), { recursive: true });
  const text = JSON.stringify(withGuards({ applied: true, changes: ['old-change'] }));
  writeFileSync(old, text);

  assert.equal(sessionDirOf(r), join(r.dir, '.git', 'agent-harness', 'rule-engine', 'sessions', 'claude-code-s1'));
  assert.deepEqual(sessionOf(r).state, empty());
  await call(h, r, shellAfter('openspec status --change add-x'));
  assert.deepEqual(guardOf(r).changes, ['add-x']);
  assert.equal(readFileSync(old, 'utf8'), text);
});
