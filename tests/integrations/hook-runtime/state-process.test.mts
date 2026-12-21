// Atomic writes and gate locks under real processes: a reader never sees a partial file, and two
// contenders race for the same lock. Integration only (spawns node).
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HANG_GUARD_MS, until } from '../../support/process.mts';
import { acquireGateLock, writeJsonAtomic } from '../../../modules/hook-runtime/api/lib/state.mts';

const dir = (): string => mkdtempSync(join(tmpdir(), 'gate-'));

test('writeJsonAtomic leaves no partial file (reader never sees invalid JSON)', async () => {
  const { spawn } = await import('node:child_process');
  const d = dir();
  const f = join(d, 'y.json');
  writeJsonAtomic(f, { n: 0 });
  const big = 'z'.repeat(300000);
  const script = join(d, 'writer.mjs');
  writeFileSync(
    script,
    `
    import { writeJsonAtomic } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'src', 'shared', 'lib', 'state.mts')).href)};
    for (let i = 1; i <= 200; i++) writeJsonAtomic(${JSON.stringify(f)}, { n: i, big: ${JSON.stringify(big)} });
  `,
  );
  const child = spawn(process.execPath, [script], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (c) => (stderr += c));
  let code = null;
  child.on('close', (c) => (code = c));
  let valid = 0;
  let invalid = 0;
  while (code === null) {
    try {
      JSON.parse(readFileSync(f, 'utf8'));
      valid++;
    } catch {
      invalid++;
    }
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.ok(valid > 0);
  assert.equal(invalid, 0);
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { n: 200, big });
  assert.deepEqual(readdirSync(d).sort(), ['writer.mjs', 'y.json']);
});

test('two real processes: exactly one acquires the same lock dir', async () => {
  const { spawn } = await import('node:child_process');
  const d = dir();
  const go = join(d, 'go');
  const done = join(d, 'done');
  const script = join(d, 'contender.mjs');
  const url = pathToFileURL(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'src', 'shared', 'lib', 'state.mts'),
  ).href;
  writeFileSync(
    script,
    `
    import { existsSync, writeFileSync } from 'node:fs';
    import { acquireGateLock } from ${JSON.stringify(url)};
    const lockDir = ${JSON.stringify(join(d, 'locks'))};
    writeFileSync(${JSON.stringify(d)} + '/ready-' + process.pid, '');
    while (!existsSync(${JSON.stringify(go)})) {}
    const h = acquireGateLock(lockDir);
    console.log(h ? h.path : 'null');
    // The owner holds the lock until the test has both answers (or has removed the folder).
    while (h && !existsSync(${JSON.stringify(done)}) && existsSync(lockDir)) await new Promise((r) => setTimeout(r, 10));
    h?.release();
  `,
  );
  const run = () => {
    const c = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'pipe'] });
    const r: any = { out: '', err: '', ready: null };
    r.done = new Promise((res) => c.on('close', (code) => res({ code, out: r.out.trim(), err: r.err })));
    r.first = new Promise<void>((res) => c.stdout.once('data', () => res()));
    c.stdout.on('data', (x) => (r.out += x));
    c.stderr.on('data', (x) => (r.err += x));
    return r;
  };
  const a = run();
  const b = run();
  const ready = () => readdirSync(d).filter((name) => name.startsWith('ready-')).length === 2;
  await until(ready, HANG_GUARD_MS, 'both contenders to reach the start line');
  writeFileSync(go, '');
  await Promise.all([a.first, b.first]);
  writeFileSync(done, '');
  const [ra, rb] = await Promise.all([a.done, b.done]);
  assert.equal(ra.err + rb.err, '');
  const outs = [ra.out, rb.out].sort();
  assert.equal(outs[0], join(d, 'locks', 'gate.lock.1'));
  assert.equal(outs[1], 'null');
  // the owner released before exiting; a third acquire now succeeds as the next generation
  const third = acquireGateLock(join(d, 'locks'))!;
  assert.equal(third.path, join(d, 'locks', 'gate.lock.2'));
  assert.equal(acquireGateLock(join(d, 'locks')), null);
  third.release();
  const fourth = acquireGateLock(join(d, 'locks'))!;
  assert.equal(fourth.path, join(d, 'locks', 'gate.lock.3'));
  fourth.release();
});
