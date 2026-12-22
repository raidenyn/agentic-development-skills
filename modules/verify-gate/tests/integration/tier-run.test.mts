// One tiered run against a real repo: what it publishes, and which incomplete runs publish nothing.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { directSpawn } from '../../../../tests/support/process.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import type { TieredRepo } from '../../../../tests/support/tiered.mts';

const lib = (name: string) => import(pathToFileURL(join(ASSETS.verifyGate, 'lib', name)).href);
const { runTier } = await lib('tiers.mjs');
const { parseLevels } = await lib('levels.mjs');
const { localLock } = await lib('gate.mjs');

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});
async function repo(): Promise<TieredRepo> {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  return r;
}

// A clock at the real time that a test can push ahead; timers stay real and are never waited for.
function movableClock() {
  let ahead = 0;
  return {
    now: () => Date.now() + ahead,
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    expire: () => {
      ahead = 3_600_000;
    },
  };
}

function start(r: TieredRepo, level: 'turn-end' | 'task-end', extra: Record<string, unknown> = {}) {
  const seen: { failures: string[][]; incomplete: string[] } = { failures: [], incomplete: [] };
  const clock = movableClock();
  const ctx = {
    repoRoot: r.dir,
    stateDir: r.toolDir,
    trigger: 'turn-end',
    hook: true,
    spawn: directSpawn,
    lock: localLock,
    clock,
    signal: new AbortController().signal,
    deadline: Date.now() + 600_000,
    onStableFailure: async (outcomes: any[]) => {
      seen.failures.push(outcomes.filter((o) => o.state === 'failed').map((o) => o.id));
    },
    onIncomplete: async (key: string) => {
      seen.incomplete.push(key);
    },
    ...extra,
  };
  mkdirSync(r.toolDir, { recursive: true });
  return { seen, clock, result: runTier(parseLevels(r.section), level, ctx) as Promise<any> };
}
const run = async (r: TieredRepo, level: 'turn-end' | 'task-end', extra: Record<string, unknown> = {}) => {
  const { seen, result } = start(r, level, extra);
  return { ...(await result), seen };
};
const states = (result: any) => Object.fromEntries(result.outcomes.map((o: any) => [o.id, o.state]));

test('a stable failure keeps its sibling pass and is reported once under the lock', async () => {
  const r = await repo();
  r.on('unit', 'exit 1');
  const locked: boolean[] = [];
  const result = await run(r, 'turn-end', {
    onStableFailure: async () => {
      locked.push((await localLock.acquire(r.toolDir)) === null);
    },
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(states(result), { lint: 'passed', unit: 'failed' });
  assert.deepEqual(locked, [true]);
  r.ran();
  await run(r, 'turn-end');
  assert.deepEqual(r.ids(), ['unit']);
});

for (const [name, mutate] of [
  ['content', (r: TieredRepo) => `echo late > "${join(r.dir, 'late.js')}"`],
  ['HEAD', (r: TieredRepo) => `git -C "${r.dir}" commit -q --allow-empty -m moved`],
  ['the branch', (r: TieredRepo) => `git -C "${r.dir}" checkout -q -b elsewhere`],
  ['the config', (r: TieredRepo) => `printf '{}' > "${join(r.dir, '.agents/harness.json')}"`],
] as [string, (r: TieredRepo) => string][]) {
  test(`${name} that changes during the run discards every pass, without a charge`, async () => {
    const r = await repo();
    r.on('unit', mutate(r));
    const result = await run(r, 'turn-end');
    assert.equal(result.status, 'incomplete');
    assert.equal(result.cause, 'unstable');
    assert.deepEqual(result.seen, { failures: [], incomplete: [] });
    const { commands } = JSON.parse(readFileSync(join(r.toolDir, 'tiers.json'), 'utf8'));
    assert.deepEqual(
      Object.values(commands).map((c: any) => c.snapshot),
      [null, null, null, null],
    );
  });
}

test('a deadline that passes during the run publishes nothing and names the level', async () => {
  const r = await repo();
  const { result, seen, clock } = start(r, 'turn-end', {
    runCommand: async () => {
      clock.expire();
      return { code: 0, exitKind: 'exit', signal: null, timedOut: false, spawnError: null, tail: '' };
    },
  });
  const done = await result;
  assert.equal(done.cause, 'deadline');
  assert.match(
    done.diagnostic,
    /^Verification timed out\. Run node \.agents\/harness\/verify-gate\/cli\.mjs run task-end to retry with the longer budget\.$/,
  );
  assert.deepEqual(seen, { failures: [], incomplete: ['deadline:turn-end'] });
  await run(r, 'turn-end');
  assert.deepEqual(r.ids(), ['lint', 'unit'], 'both run again');
});

test('a cancelled run is aborted even when its deadline passed too', async () => {
  const r = await repo();
  const ctl = new AbortController();
  const { result, seen, clock } = start(r, 'turn-end', {
    signal: ctl.signal,
    runCommand: async () => {
      clock.expire();
      ctl.abort();
      return { code: null, exitKind: 'aborted', signal: null, timedOut: false, spawnError: null, tail: '' };
    },
  });
  assert.equal((await result).cause, 'aborted');
  assert.deepEqual(seen, { failures: [], incomplete: [] });
});

test('a lock that stays held is contention, never a charge', async () => {
  const r = await repo();
  const held = await localLock.acquire(r.toolDir);
  const result = await run(r, 'turn-end', { deadline: Date.now() });
  await held.release();
  assert.equal(result.cause, 'contended');
  assert.deepEqual(result.seen.incomplete, []);
  assert.deepEqual(r.ids(), []);
});

test('unusable input is charged by its cause and names the remedy', async () => {
  const r = await repo();
  r.section.base = 'nowhere';
  const base = await run(r, 'turn-end');
  assert.equal(base.cause, 'base');
  assert.deepEqual(base.seen.incomplete, ['input:base']);
  assert.match(base.diagnostic, /fetch it or correct verify-gate\.base/);
  r.section.base = 'main';
  mkdirSync(join(r.toolDir, 'tiers.json', 'x'), { recursive: true });
  const state = await run(r, 'turn-end');
  assert.deepEqual(state.seen.incomplete, ['input:state']);
  rmSync(join(r.toolDir, 'tiers.json'), { recursive: true });
  await r.write('new\nline.js', 'x\n');
  assert.deepEqual((await run(r, 'turn-end')).seen.incomplete, ['input:path']);
});

test('a corrupt record alone runs broadly and completes', async () => {
  const r = await repo();
  mkdirSync(r.toolDir, { recursive: true });
  writeFileSync(join(r.toolDir, 'tiers.json'), '{');
  const result = await run(r, 'turn-end');
  assert.equal(result.status, 'passed');
  assert.deepEqual(
    r.ran().map((e) => e.pending),
    [null, null],
  );
});

test('a task-end pass after a fast timeout seeds the next fast run', async () => {
  const r = await repo();
  const { result, clock } = start(r, 'turn-end', {
    runCommand: async () => {
      clock.expire();
      return { code: null, exitKind: 'timeout', signal: null, timedOut: true, spawnError: null, tail: '' };
    },
  });
  assert.equal((await result).cause, 'deadline');
  assert.equal((await run(r, 'task-end')).status, 'passed');
  assert.deepEqual(r.ids(), ['build', 'integration', 'lint', 'unit']);
  assert.equal((await run(r, 'turn-end')).status, 'skipped');
  assert.deepEqual(r.ids(), []);
});

test('a run removes the private folder a crashed run left', async () => {
  const r = await repo();
  mkdirSync(join(r.toolDir, 'run-crash'), { recursive: true });
  await run(r, 'turn-end');
  assert.equal(existsSync(join(r.toolDir, 'run-crash')), false);
  assert.deepEqual(
    readdirSync(r.toolDir).filter((n) => n.startsWith('run-')),
    [],
  );
});
