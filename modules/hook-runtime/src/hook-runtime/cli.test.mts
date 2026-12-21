import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../../../tests/support/temp.mts';
import { sectionErrors } from './cli.mts';

const config = (section: unknown) => ({ '.agents/harness.json': JSON.stringify({ 'hook-runtime': section }) });

test('check rejects a buildFiles path that leaves the repository', async () => {
  const repo = await fakeRepo({ files: config({ buildFiles: ['../outside'] }) });
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
});

test('check accepts a listed file inside the repository', async () => {
  const repo = await fakeRepo({ files: { ...config({ buildFiles: ['package.json'] }), 'package.json': '{}\n' } });
  assert.deepEqual(sectionErrors(repo.dir), []);
  await repo.cleanup();
});

test('check rejects a listed symlink that resolves outside the repository', async () => {
  const outside = await tempDir({ files: { 'secret.txt': 'outside\n' } });
  const repo = await fakeRepo({ files: config({ buildFiles: ['link'] }) });
  symlinkSync(join(outside.dir, 'secret.txt'), join(repo.dir, 'link'));
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
  await outside.cleanup();
});

test('check rejects a missing file reached through a symlinked folder outside the repository', async () => {
  const outside = await tempDir({ files: { 'secret.txt': 'outside\n' } });
  const repo = await fakeRepo({ files: config({ buildFiles: ['link/missing.txt'] }) });
  symlinkSync(outside.dir, join(repo.dir, 'link'), 'dir');
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
  await outside.cleanup();
});

test('check rejects a path containing NUL', async () => {
  const repo = await fakeRepo({ files: config({ buildFiles: ['a\0b'] }) });
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
});

test('check rejects a dangling symlink whose target is outside the repository', async () => {
  const outside = await tempDir();
  const repo = await fakeRepo({ files: config({ buildFiles: ['link'] }) });
  symlinkSync(join(outside.dir, 'missing.txt'), join(repo.dir, 'link'));
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
  await outside.cleanup();
});

test('check rejects an indirect dangling link through an outside directory', async () => {
  const outside = await tempDir();
  const repo = await fakeRepo({ files: config({ buildFiles: ['link'] }) });
  symlinkSync(outside.dir, join(repo.dir, 'hop'), 'dir');
  symlinkSync(join('hop', 'missing.txt'), join(repo.dir, 'link'));
  const errors = sectionErrors(repo.dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"hook-runtime\.buildFiles"/);
  await repo.cleanup();
  await outside.cleanup();
});
