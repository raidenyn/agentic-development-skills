// Tests for the unit preload: the no-spawn guard in this process and in file workers, and unit tests
// running with the real send windows.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { Worker, type WorkerOptions } from 'node:worker_threads';

const NOOP = new URL('./fixtures/noop-worker.mjs', import.meta.url);
const SPAWNER = new URL('./fixtures/spawn-worker.mjs', import.meta.url);

async function run(url: URL, opts: WorkerOptions = {}): Promise<{ messages: unknown[]; code: number; stderr: string }> {
  const worker = new Worker(url, { stderr: true, ...opts });
  let stderr = '';
  worker.stderr?.on('data', (d: Buffer) => (stderr += d));
  const messages: unknown[] = [];
  worker.on('message', (m: unknown) => messages.push(m));
  const [code] = (await once(worker, 'exit')) as [number];
  return { messages, code, stderr };
}

test('unit tests run without the test send budget', () => {
  assert.equal(process.env.AGENT_HARNESS_SEND_BUDGET_MS, undefined);
});

test('a named execFileSync import throws', () => {
  assert.throws(() => execFileSync('git', ['status']), /unit test started an outside program: git status/);
});

test('spawn throws', () => {
  assert.throws(() => spawn('sh', ['-c', 'true']), /unit test started an outside program: sh/);
});

test('a file Worker is allowed and guarded', async () => {
  const r = await run(NOOP);
  assert.equal(r.code, 0);
  assert.equal(r.stderr, '');
});

test('a worker inherits the guard', async () => {
  const r = await run(SPAWNER);
  assert.match(String(r.messages[0]), /outside program: git/);
  assert.equal(r.stderr, '');
});

test('an eval worker throws', () => {
  assert.throws(() => new Worker('0', { eval: true }), /eval worker/);
});

test('a worker started after chdir is guarded', async (t) => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(tmpdir());
  const r = await run(SPAWNER);
  assert.match(String(r.messages[0]), /outside program: git/);
});

test('a worker given its own execArgv is guarded', async () => {
  const r = await run(SPAWNER, { execArgv: [] });
  assert.match(String(r.messages[0]), /outside program: git/);
});

test('a worker started with no execArgv under node --test is guarded', async () => {
  const r = await run(SPAWNER);
  assert.match(String(r.messages[0]), /outside program: git/);
  assert.equal(r.stderr, '');
});
