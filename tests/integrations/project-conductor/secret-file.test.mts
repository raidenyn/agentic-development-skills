// A FIFO opened for reading with no writer waits until one appears, so the secret's open must not wait on the type
// it is about to refuse. This is an integration test because a unit test may not run `mkfifo`.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { openSecretFile, readSecret, secretPath } from '../../../modules/execution/src/conductor/lib/webhook.mts';
import { tempDir } from '../../support/temp.mts';

const run = promisify(execFile);

test('the secret reader refuses a FIFO instead of waiting for a writer', { timeout: 10_000 }, async (t) => {
  const tmp = await tempDir();
  t.after(tmp.cleanup);
  const path = secretPath(tmp.dir);
  await mkdir(join(tmp.dir, 'userdata', 'secrets'), { recursive: true });
  await run('mkfifo', [path]);
  const files = { open: openSecretFile, uid: process.getuid?.() ?? 0 };
  const read = await readSecret(files, tmp.dir);
  assert.match(read.ok ? '' : read.reason, /not a regular file/);
});
