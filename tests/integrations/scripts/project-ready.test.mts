// Starts scripts/project-ready.mts as a program; its decisions are unit-tested next to the script.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { runNode } from '../../support/process.mts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');

test('the script runs when it is started through a symlinked folder', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'project-ready-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(ROOT, join(dir, 'repo'));
  // With no board named it stops at its usage error, before any call to GitHub.
  const env = { ...process.env, PROJECT_OWNER: '', PROJECT_NUMBERS: '' };
  const run = await runNode(join(dir, 'repo', 'scripts', 'project-ready.mts'), [], { cwd: dir, env });
  assert.equal(run.code, 2);
  assert.match(run.stderr, /Set PROJECT_OWNER and PROJECT_NUMBERS/);
});
