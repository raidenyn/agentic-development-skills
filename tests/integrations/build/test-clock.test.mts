// The test clock is really in force where the tests count on it: a preload that silently stopped
// loading would leave the budgets real and every other test still passing on a quiet machine.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { after, test } from 'node:test';
import { HANG_GUARD_MS, runNode } from '../../support/process.mts';
import { tempDir } from '../../support/temp.mts';
import { heldClockEnv, stretchChildTimeouts } from '../../support/test-clock.mts';

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// A child that outlives a 500 ms limit by sleeping 1.5 s without a timer: with the limit as written
// it is always killed, stretched 100 times it always finishes, however loaded the machine is.
const OUTLIVES = `
  import { execFileSync } from 'node:child_process';
  const nap = 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)';
  const outlives = () => {
    try {
      execFileSync(process.execPath, ['-e', nap], { timeout: 500 });
      return 'finished';
    } catch (err) {
      return err.code;
    }
  };
`;

const PROBE = `${OUTLIVES}
  import { isMainThread, parentPort, Worker } from 'node:worker_threads';
  const before = Date.now();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  const seen = { passed: Date.now() - before, child: outlives() };
  if (!isMainThread) parentPort.postMessage(seen);
  else {
    new Worker(new URL(import.meta.url)).once('message', (worker) => {
      process.stdout.write(JSON.stringify({ main: seen, worker }));
    });
  }
`;

test('a spawned node on the held clock has a frozen Date.now and stretched child limits, workers too', {
  timeout: HANG_GUARD_MS,
}, async (t) => {
  const dir = await tempDir();
  cleanups.push(dir.cleanup);
  await dir.write('probe.mjs', PROBE);
  const out = await runNode(join(dir.dir, 'probe.mjs'), [], {
    env: heldClockEnv(join(dir.dir, 'clock')),
    signal: t.signal,
  });
  assert.equal(out.code, 0, out.stderr);
  const stopped = { passed: 0, child: 'finished' };
  assert.deepEqual(JSON.parse(out.stdout), { main: stopped, worker: stopped });
});

// Handler workers of a test's own process start too late for NODE_OPTIONS to reach them.
test('stretchChildTimeouts reaches the workers this process starts afterwards', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const dir = await tempDir();
  cleanups.push(dir.cleanup);
  await dir.write(
    'worker.mjs',
    `${OUTLIVES}\nimport { parentPort } from 'node:worker_threads';\nparentPort.postMessage(outlives());\n`,
  );
  stretchChildTimeouts();
  const worker = new Worker(pathToFileURL(join(dir.dir, 'worker.mjs')));
  cleanups.push(async () => void (await worker.terminate()));
  const seen = await new Promise((resolve, reject) => worker.once('message', resolve).once('error', reject));
  assert.equal(seen, 'finished');
});
