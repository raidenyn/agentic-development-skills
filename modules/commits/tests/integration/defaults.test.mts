// Criterion 1: with no settings, the built commits validator gives today's verdict and stderr text
// for every case recorded from scripts/skills/commit-msg.mts. Each case runs in a fresh throwaway
// repo with no `.agents/harness.json`, so the defaults apply, and with `cwd: repo.dir`, so the tool
// resolves that fixture repo and its comment character, never this checkout.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { ASSETS } from '../../../../tests/support/assets.mts';
import { COMMIT_CASES } from '../support/commit-cases.mts';
import type { CommitCase } from '../support/commit-cases.mts';
import { runNode } from '../../../../tests/support/process.mts';
import type { RunResult } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import { childLimitsEnv } from '../../../../tests/support/test-clock.mts';

const CLI = join(ASSETS.commits, 'cli.mjs');
const MESSAGE = 'message.txt';

type Cleanup = () => Promise<void> | void;
const cleanups: Cleanup[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** The case's text linted in its own settings-free repo, as a title or through a message file. */
async function lintCase(c: CommitCase): Promise<RunResult> {
  const repo = await tempRepo();
  cleanups.push(repo.cleanup);
  if (c.mode === 'title') return runNode(CLI, ['lint', '--title', c.text], { cwd: repo.dir, env: childLimitsEnv() });
  if (c.commentChar !== undefined) repo.git('config', 'core.commentChar', c.commentChar);
  await repo.write(MESSAGE, c.text);
  return runNode(CLI, ['lint', '--file', join(repo.dir, MESSAGE)], { cwd: repo.dir, env: childLimitsEnv() });
}

/** The case's text, shortened by code point so a test name stays readable and valid. */
function label(text: string): string {
  const chars = Array.from(text);
  return JSON.stringify(chars.length > 24 ? `${chars.slice(0, 24).join('')}…` : text);
}

for (const [index, c] of COMMIT_CASES.entries()) {
  test(`case ${index + 1} ${c.mode} ${label(c.text)}`, async () => {
    const result = await lintCase(c);
    if (c.expected === null) {
      assert.deepEqual(result, { code: 0, stdout: '', stderr: '' }, JSON.stringify(c.text));
      return;
    }
    assert.equal(result.code, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, `${c.expected}\n`);
  });
}
