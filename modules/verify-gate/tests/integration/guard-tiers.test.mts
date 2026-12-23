// The guard against rewritten tests in the tiered run: nothing of a flagged run is published at
// either level, a deadline opens a baseline, and a fast pass does not end one of task-end.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { directSpawn } from '../../../../tests/support/process.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import type { TieredRepo } from '../../../../tests/support/tiered.mts';
import { proofCtx } from '../../../../tests/support/verify.mts';

const lib = (name: string) => import(pathToFileURL(join(ASSETS.verifyGate, 'lib', name)).href);
const { runTier } = await lib('tiers.mjs');
const { parseLevels } = await lib('levels.mjs');
const { localLock } = await lib('gate.mjs');
const { createVerifyHandler } = await import(pathToFileURL(join(ASSETS.verifyGate, 'handler.mjs')).href);
const handler = createVerifyHandler();

type Level = 'turn-end' | 'task-end';

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});
async function repo(): Promise<TieredRepo> {
  const r = await tieredRepo({ 'src/a.js': 'a\n', 'a.test.js': '1\n' });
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

function run(r: TieredRepo, level: Level, extra: Record<string, unknown> = {}): Promise<any> {
  mkdirSync(r.toolDir, { recursive: true });
  return runTier(parseLevels(r.section), level, {
    repoRoot: r.dir,
    stateDir: r.toolDir,
    trigger: 'turn-end',
    hook: true,
    spawn: directSpawn,
    lock: localLock,
    clock: movableClock(),
    signal: new AbortController().signal,
    deadline: Date.now() + 600_000,
    ...extra,
  });
}

const proof = (r: TieredRepo, name = 'verify-pass') => handler.proofs[name](proofCtx(r));
const baseline = (r: TieredRepo) => join(r.toolDir, 'guard.json');
const rewrite = (r: TieredRepo, text = '2\n') => r.write('a.test.js', text);

async function fails(r: TieredRepo, level: Level, id: string) {
  r.on(id, 'exit 1');
  assert.equal((await run(r, level)).status, 'failed');
  r.on(id, '');
}

test('a pass after a rewritten test is flagged and nothing of it is published', async () => {
  const r = await repo();
  await fails(r, 'turn-end', 'unit');
  await rewrite(r);
  const seen: string[][] = [];
  const result = await run(r, 'turn-end', {
    onFlagged: async (flagged: any) => {
      seen.push(flagged.labels);
    },
  });
  assert.equal(result.status, 'flagged');
  assert.deepEqual(result.flagged.labels, ['a.test.js']);
  assert.deepEqual(seen, [['a.test.js']]);
  assert.equal(await proof(r), 'verify-pass: no fast pass');
  r.ran();
  await run(r, 'turn-end');
  assert.deepEqual(r.ids(), ['lint', 'unit']);
});

test('a failed task-end publishes no sibling success while flagged', async () => {
  const r = await repo();
  await fails(r, 'turn-end', 'unit');
  await rewrite(r);
  r.on('integration', 'exit 1');
  const result = await run(r, 'task-end', {
    onFlagged: async () => assert.fail('a failed run is not reported as flagged'),
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.flagged.labels, ['a.test.js']);
  r.ran();
  await run(r, 'turn-end');
  assert.deepEqual(r.ids(), ['lint', 'unit']);
});

test('a fast pass does not end a baseline of task-end', async () => {
  const r = await repo();
  await fails(r, 'task-end', 'integration');
  await r.write('src/a.js', 'b\n');
  assert.equal((await run(r, 'turn-end')).status, 'passed');
  assert.equal(existsSync(baseline(r)), true);
  await rewrite(r);
  assert.equal((await run(r, 'task-end')).status, 'flagged');
});

test('a task-end failure raises the level, and an unflagged task-end ends the baseline', async () => {
  const r = await repo();
  await fails(r, 'turn-end', 'unit');
  await fails(r, 'task-end', 'integration');
  assert.equal((await run(r, 'turn-end')).status, 'skipped');
  assert.equal(existsSync(baseline(r)), true);
  assert.equal((await run(r, 'task-end')).status, 'passed');
  assert.equal(existsSync(baseline(r)), false);
});

const expiring = () => {
  const clock = movableClock();
  const runCommand = async () => {
    clock.expire();
    return { code: 0, exitKind: 'exit', signal: null, timedOut: false, spawnError: null, tail: '' };
  };
  return { clock, runCommand };
};

test('a deadline opens a baseline', async () => {
  const r = await repo();
  assert.equal((await run(r, 'turn-end', expiring())).cause, 'deadline');
  rmSync(join(r.dir, 'a.test.js'));
  assert.equal((await run(r, 'turn-end')).status, 'flagged');
});

test('a run that expired before its inputs were read opens none', async () => {
  const r = await repo();
  const clock = movableClock();
  clock.expire();
  assert.equal((await run(r, 'turn-end', { clock, deadline: Date.now() })).status, 'incomplete');
  assert.equal(existsSync(baseline(r)), false);
});

test('an unstable failing run opens no baseline', async () => {
  const r = await repo();
  r.on('unit', `echo late > "${join(r.dir, 'src/a.js')}"; exit 1`);
  assert.equal((await run(r, 'turn-end')).cause, 'unstable');
  assert.equal(existsSync(baseline(r)), false);
});

for (const [name, dirty] of [
  ['clean', false],
  ['dirty', true],
] as const) {
  test(`a flagged ${name} task-end binds no proof and warns of no checkout`, async () => {
    const r = await repo();
    await fails(r, 'task-end', 'integration');
    await rewrite(r);
    if (!dirty) r.git('commit', '-q', '-am', 'rewrite');
    const result = await run(r, 'task-end');
    assert.equal(result.status, 'flagged');
    assert.ok(!result.dirty);
    assert.equal(
      await proof(r, 'verify-task-end-pass'),
      dirty ? 'verify-task-end-pass: dirty checkout' : 'verify-task-end-pass: no task-end pass',
    );
  });
}
