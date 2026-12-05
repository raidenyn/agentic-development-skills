import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

const WORKFLOW_URL = new URL('../.github/workflows/head-review.yml', import.meta.url);
const workflow = await readFile(WORKFLOW_URL, 'utf8');

const LINES: Array<[string, RegExp]> = [
  ['triggers', /types: \[opened, edited, synchronize, reopened, ready_for_review\]/],
  ['contents permission', /^\s+contents: read$/m],
  ['pull-requests permission', /^\s+pull-requests: read$/m],
  ['job name', /^ {2}head-review:$/m],
  ['job timeout', /^ {4}timeout-minutes: 5$/m],
  ['concurrency group', /group: head-review-\$\{\{ github\.event\.pull_request\.number \}\}/],
  ['cancel in progress', /cancel-in-progress: true/],
  ['checkout of the base commit', /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/],
  ['full history', /fetch-depth: 0/],
  ['no persisted credentials', /persist-credentials: false/],
  ['node from .nvmrc', /node-version-file: \.nvmrc/],
  ['bootstrap test', /\[ ! -f \.agents\/harness\/hooked-rules\/lib\/head-review\.mjs \]/],
  ['git credential helper', /gh auth setup-git/],
  ['CLI call', /cli\.mjs head-review --pr "\$PR" --ci/],
  ['token', /GH_TOKEN: \$\{\{ github\.token \}\}/],
  ['PR number from env', /PR: \$\{\{ github\.event\.pull_request\.number \}\}/],
  ['repo', /GH_REPO: \$\{\{ github\.repository \}\}/],
];

for (const [name, pattern] of LINES) {
  test(`head-review workflow has ${name}`, () => {
    assert.match(workflow, pattern);
  });
}

test('head-review workflow keeps untrusted values out of run scripts', () => {
  const run = workflow.match(/^ +run: \|\n((?: {10,}.*\n|\n)+)/m);
  assert.ok(run, 'the check step has a run block');
  assert.doesNotMatch(run[1], /\$\{\{/);
});
