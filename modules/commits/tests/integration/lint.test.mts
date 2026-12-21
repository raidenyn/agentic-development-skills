// commits cli.mjs lint (design D2, spec "Output and exit codes" and "Modes") spawned against throwaway
// git repos: a range naming its one bad commit, a merge and a fixup! commit passing, a dash-leading
// range and an unknown revision reaching git as data, the unchanged work tree, a title and body whose
// footer is bad, and a real `git commit -v` message captured by a commit-msg hook with `;` comments.
// Every command runs with `cwd: repo.dir`, so the tool resolves the repo and the comment character
// from the fixture, never from this checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';
import { childLimitsEnv } from '../../../../tests/support/test-clock.mts';

const CLI = join(ASSETS.commits, 'cli.mjs');
const CONFIG = '.agents/harness.json';

type Cleanup = () => Promise<void> | void;
const cleanups: Cleanup[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** A real repo, committed unless the caller writes a config first; cleaned up after the file runs. */
async function repo(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

// The CLI's git calls have a 2 s limit, which a loaded machine must not reach.
const lint = (dir: string, ...args: string[]) => runNode(CLI, ['lint', ...args], { cwd: dir, env: childLimitsEnv() });

const nonEmptyLines = (text: string): string[] => text.split('\n').filter((line) => line !== '');

/** A commit with no file change, so the range tests only need messages. */
function commit(r: TempRepo, message: string): void {
  r.git('commit', '-q', '--allow-empty', '-m', message);
}

/** The message file git's commit-msg hook receives for a real `git commit -v`. */
interface CaptureRepo {
  repo: TempRepo;
  capture: string;
  editor: string;
}

/** The skills test's captureRepo, reduced to the hook and editor these cases need. */
async function captureRepo(): Promise<CaptureRepo> {
  const r = await repo();
  r.git('config', 'core.commentChar', ';');
  const capture = join(r.dir, 'captured-msg');
  const hook = join(r.dir, '.git', 'hooks', 'commit-msg');
  writeFileSync(hook, '#!/bin/sh\ncat "$1" > "$CAPTURE"\n', { mode: 0o755 });
  chmodSync(hook, 0o755);
  const editor = join(r.dir, 'editor.sh');
  writeFileSync(editor, '#!/bin/sh\n{ printf "feat: x\\n\\n"; cat "$1"; } > "$1.tmp"\nmv "$1.tmp" "$1"\n', {
    mode: 0o755,
  });
  chmodSync(editor, 0o755);
  return { repo: r, capture, editor };
}

test('a range names the bad commit by its short sha and header', async () => {
  const r = await repo();
  commit(r, 'feat: a');
  commit(r, 'update stuff');
  const badSha = r.git('rev-parse', 'HEAD').trim();
  commit(r, 'feat: c');

  const result = await lint(r.dir, '--range', 'HEAD~3..HEAD');
  assert.equal(result.code, 1);
  const lines = nonEmptyLines(result.stderr);
  assert.equal(lines.length, 3, result.stderr);
  for (const line of lines) assert.ok(line.startsWith(`${badSha.slice(0, 7)} update stuff: `), line);
  assert.ok(result.stderr.includes(`invalid commit header: 'update stuff'`), result.stderr);
  assert.ok(!result.stderr.includes('feat: c'), result.stderr);
});

test('a range passes a --no-ff merge and a fixup! commit', async () => {
  // The merge message would pass the default pass pattern anyway; the exact-argv unit test in
  // modules/commits/src/commits/cli.test.mts pins `--no-merges`, so this case proves the fixup! prefix too.
  const r = await repo();
  commit(r, 'feat: a');
  r.git('checkout', '-q', '-b', 'feature');
  commit(r, 'feat: b');
  r.git('checkout', '-q', 'main');
  commit(r, 'feat: main change');
  r.git('merge', '--no-ff', '--no-edit', 'feature');
  commit(r, 'fixup! feat: a');

  const result = await lint(r.dir, '--range', 'HEAD~2..HEAD');
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
});

test('a range starting with a dash reaches git after --end-of-options', async () => {
  const r = await repo();
  const result = await lint(r.dir, '--range', '-x..HEAD');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^error: git /);
  assert.ok(result.stderr.includes('--end-of-options -x..HEAD: '), result.stderr);
  assert.ok(!result.stderr.includes('usage:'), result.stderr);
});

test('an unknown revision prints the git error and exits 1', async () => {
  const r = await repo();
  const result = await lint(r.dir, '--range', 'nope..HEAD');
  assert.equal(result.code, 1);
  assert.match(result.stderr, /^error: git rev-list --reverse --no-merges --end-of-options nope\.\.HEAD: /);
});

test('lint leaves the work tree unchanged', async () => {
  const r = await repo();
  commit(r, 'update stuff');
  assert.equal(r.git('status', '--porcelain'), '');
  const result = await lint(r.dir, '--range', 'HEAD~1..HEAD');
  assert.equal(result.code, 1);
  assert.equal(r.git('status', '--porcelain'), '');
});

test('--title checks the body and names the missing bang', async () => {
  const r = await repo({ [CONFIG]: `${JSON.stringify({ commits: { breakingNeedsBang: true } })}\n` });
  const result = await lint(r.dir, '--title', 'feat: x\n\nBREAKING CHANGE: y');
  assert.equal(result.code, 1);
  assert.equal(result.stderr, "a BREAKING CHANGE footer requires '!' in the header, e.g. 'feat!: ...'\n");
});

test('--file accepts a real git commit -v message with ; comments', async () => {
  const { repo: r, capture, editor } = await captureRepo();
  await r.write('a.txt', 'a\n');
  r.git('add', 'a.txt');
  execFileSync('git', ['commit', '-q', '-v'], {
    cwd: r.dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CAPTURE: capture, GIT_EDITOR: editor },
  });
  const message = readFileSync(capture, 'utf8');
  assert.ok(message.includes(';'), message);
  assert.ok(message.includes('; ------------------------ >8 ------------------------'), message);
  assert.ok(message.includes('diff --git'), message);

  const result = await lint(r.dir, '--file', capture);
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
});
