// The lock's wall-clock waits: a second holdLock waits about a second, and a lost session lock is
// reported after its window. Integration only (real timers).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { tempRepo } from '../../support/temp.mts';
import { holdLock, WAIT_MS } from '../../../modules/hooked-rules/src/hooked-rules/lib/ledger.mts';
import { sessionDir, SESSION_FILE, withSession } from '../../../modules/hooked-rules/src/hooked-rules/lib/session.mts';

const empty = (): any => ({ version: 1, changes: [], applied: false, stops: [] });
const stateDirOf = (r: any, agent = 'main'): string => join(r.dir, '.state', agent);
const sessionDirOf = (r: any): string => sessionDir({ repoRoot: r.dir, host: 'claude-code', sessionId: 's1' });
const sessionPath = (r: any): string => join(sessionDirOf(r), SESSION_FILE);
const sessionLock = (r: any): string => join(sessionDirOf(r), 'ledger.lock');
const repo = (): Promise<any> => tempRepo();

test('a second holdLock in one process waits its turn no longer than the lock wait', async () => {
  const r = await repo();
  const first = await holdLock(stateDirOf(r));
  assert.equal(first.locked, true);
  const clock = fakeClock(Date.now());
  let settled = false;
  const waiting = holdLock(stateDirOf(r), { clock: clock.timers });
  waiting.then(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  await clock.advance(WAIT_MS - 1);
  assert.equal(settled, false, 'the turn was still waiting inside the lock wait');
  await clock.advance(1);
  const second = await waiting;
  assert.equal(second.locked, false, 'the queue turn could not start in time');
  await second.release();
  await first.release();
  const third = await holdLock(stateDirOf(r));
  assert.equal(third.locked, true, 'the next call acquires once the holder leaves');
  await third.release();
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
