// One gate run on the injected clock (design D1): the lock wait and the run's duration come from the
// fake clock, so neither result depends on the wall clock.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeClock } from '../../../../../tests/support/clock.mts';
import { PROOF, runGate, verifyPass } from './gate.mts';
import type { RunResult } from './run.mts';

const KEY = { tree: 'tree', stat: 'stat', statMap: new Map<string, string>(), blobs: new Map<string, string>() };
const START = Date.now();
const LOCK_WAIT_MS = 2000;
const RUN_MS = 500;

// A gate lock another process holds until the clock has moved past the wait, and a run that resolves
// once 500 ms of clock time passed. The clock starts at the real time, like every rewritten test.
function fixture() {
  const clock = fakeClock(START);
  const heldUntil = START + LOCK_WAIT_MS;
  let acquisitions = 0;
  const lock = {
    async acquire() {
      acquisitions += 1;
      return clock.now() >= heldUntil ? { release: async () => {} } : null;
    },
  };
  const run = (): RunResult => ({
    code: 0,
    exitKind: 'exit',
    signal: null,
    timedOut: false,
    spawnError: null,
    tail: '',
  });
  const runCommand = () => new Promise<RunResult>((resolve) => clock.setTimer(() => resolve(run()), RUN_MS));
  const noSpawn = (): Promise<never> => Promise.reject(new Error('the fake runCommand starts no process'));
  return { clock, lock, runCommand, noSpawn, acquisitions: () => acquisitions };
}

test('runGate reads the lock wait and the duration from the clock', async () => {
  const { clock, lock, runCommand, noSpawn, acquisitions } = fixture();
  const dir = mkdtempSync(join(tmpdir(), 'verify-gate-clock-'));
  try {
    const result = await clock.run(
      runGate({
        repoRoot: dir,
        trigger: 'turn-end',
        config: { command: ['true'] },
        stateDir: dir,
        // Past the lock wait, so a gate that never takes the clock gives up instead of polling forever.
        deadline: START + LOCK_WAIT_MS + 1000,
        lock,
        spawn: noSpawn as never,
        contentKey: async () => KEY,
        changedFiles: async () => ({ base: 'origin/main', files: [] }),
        runCommand: runCommand as never,
        clock,
        elapsedNow: clock.now,
      }),
    );
    assert.equal(result.status, 'passed');
    assert.ok(acquisitions() > 1, 'the gate waited for the lock');
    assert.equal(clock.now() - START, LOCK_WAIT_MS + RUN_MS, 'the lock wait is not part of the duration');
    assert.equal(result.durationMs, RUN_MS);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyPass measures its lock wait on the clock it is given', async () => {
  const clock = fakeClock(START + 3_600_000); // far ahead of the real time
  const heldUntil = clock.now() + 500; // inside the proof's wait window
  const lock = {
    async acquire() {
      return clock.now() >= heldUntil ? { release: async () => {} } : null;
    },
  };
  const dir = mkdtempSync(join(tmpdir(), 'verify-gate-proof-'));
  try {
    const proof = await clock.run(verifyPass({ repoRoot: dir, config: {}, stateDir: dir, lock, clock }));
    assert.equal(proof, PROOF.none, 'the proof waited for the lock and then read the pass record');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
