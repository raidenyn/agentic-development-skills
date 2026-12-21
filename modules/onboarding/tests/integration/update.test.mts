// superspec-setup's update mode (design D1-D7): the nine marked shell blocks of references/update.md,
// run as the skill runs them, from inside a temp consumer repository. The schema folder, the stamp,
// the fork and every edit are real files and real commits; nothing is mocked but `openspec`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const UPDATE = join(ROOT, 'modules', 'onboarding', 'skills', 'superspec-setup', 'references', 'update.md');
const DIR = 'openspec/schemas/superspec';
const STAMP = '.superspec-source.yaml';
const REPORTS = 'openspec/superspec-updates';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** A temp folder removed after the run; for PATH stubs. */
function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(async () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

let stubBin: string | undefined;

/** The `openspec` stub: the blocks only check that it exists. */
function bin(): string {
  if (stubBin === undefined) {
    stubBin = scratch('superspec-bin-');
    writeFileSync(join(stubBin, 'openspec'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  }
  return stubBin;
}

/** A PATH folder whose `git` fails `merge-file` and passes everything else on. */
function failingGit(): string {
  const dir = scratch('superspec-git-');
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const body = `#!/bin/sh\nif [ "$1" = merge-file ]; then exit 255; fi\nexec '${real}' "$@"\n`;
  writeFileSync(join(dir, 'git'), body, { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `tee` refuses every append. */
function failingTee(): string {
  const dir = scratch('superspec-tee-');
  writeFileSync(join(dir, 'tee'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `od` fails, as an unreadable last byte would. */
function failingOd(): string {
  const dir = scratch('superspec-od-');
  writeFileSync(join(dir, 'od'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `tail` fails, so `od` would otherwise read empty input. */
function failingTail(): string {
  const dir = scratch('superspec-tail-');
  writeFileSync(join(dir, 'tail'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `comm` fails, as an unreadable manifest comparison would. */
function failingComm(): string {
  const dir = scratch('superspec-comm-');
  writeFileSync(join(dir, 'comm'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `comm` succeeds but leaves `$work/drift` unreadable. */
function vanishingComm(): string {
  const dir = scratch('superspec-comm-vanish-');
  const body = [
    '#!/bin/sh',
    'work=$(dirname "$2")',
    'rm -f "$work/drift"',
    'ln -s missing "$work/drift"',
    'exit 0',
    '',
  ].join('\n');
  writeFileSync(join(dir, 'comm'), body, { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `mv` refuses to consume `$work/approved`. */
function failingApprovedMove(): string {
  const dir = scratch('superspec-mv-');
  const real = execFileSync('sh', ['-c', 'command -v mv'], { encoding: 'utf8' }).trim();
  const body = `#!/bin/sh\ncase "$1" in */approved) exit 1;; esac\nexec '${real}' "$@"\n`;
  writeFileSync(join(dir, 'mv'), body, { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `cp` copies, then replaces the leaf with a directory symlink. */
function directorySymlinkAfterCopy(): string {
  const dir = scratch('superspec-cp-');
  const real = execFileSync('sh', ['-c', 'command -v cp'], { encoding: 'utf8' }).trim();
  const body = [
    '#!/bin/sh',
    `'${real}' "$@" || exit $?`,
    'mkdir -p "../../escaped" || exit 1',
    'rm -f "$1" || exit 1',
    'ln -s "../../escaped" "$1" || exit 1',
    'exit 0',
    '',
  ].join('\n');
  writeFileSync(join(dir, 'cp'), body, { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `cat` fails only on the report draft. */
function failingDraftCat(): string {
  const dir = scratch('superspec-cat-');
  const real = execFileSync('sh', ['-c', 'command -v cat'], { encoding: 'utf8' }).trim();
  const body = `#!/bin/sh\ncase "$1" in *report.md) exit 1;; esac\nexec '${real}' "$@"\n`;
  writeFileSync(join(dir, 'cat'), body, { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `wc -l` reports more lines than the drift has. */
function overcountingWc(): string {
  const dir = scratch('superspec-wc-');
  writeFileSync(join(dir, 'wc'), '#!/bin/sh\necho 999\n', { mode: 0o755 });
  return dir;
}

/** A PATH folder whose `cat` writes a report into the leaf and fails while reading the draft output. */
function intrudingCat(): string {
  const dir = scratch('superspec-cat-intrude-');
  const real = execFileSync('sh', ['-c', 'command -v cat'], { encoding: 'utf8' }).trim();
  const body = [
    '#!/bin/sh',
    'case "$1" in',
    "  *report.out) echo 'a report another process wrote'; exit 1 ;;",
    'esac',
    `exec '${real}' "$@"`,
    '',
  ].join('\n');
  writeFileSync(join(dir, 'cat'), body, { mode: 0o755 });
  return dir;
}

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs one block from `update.md` on stdin, from inside `repo`, as the skill runs it. */
function run(repo: TempRepo, name: string, shell = 'bash', extraPath: string[] = []): Ran {
  const path = [...extraPath, bin(), process.env.PATH ?? ''].join(':');
  return spawnSync(shell, ['-s'], {
    input: block(name),
    cwd: repo.dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: path },
  });
}

function ok(out: Ran, label: string): void {
  assert.equal(out.status, 0, `${label}:\n${out.stderr}`);
}

/** An expected refusal: exit 1 and a `stop: ` line naming the reason. */
function stops(out: Ran, reason: RegExp): void {
  assert.equal(out.status, 1, `expected a stop, got exit ${out.status}:\n${out.stdout}`);
  assert.match(out.stderr, /^stop: /m);
  assert.match(out.stderr, reason);
}

let cachedBlocks: Map<string, string> | undefined;

/** The ```` ```bash ```` fences of `update.md`, keyed by their `# update:<name>` first line. */
function blocks(): Map<string, string> {
  if (cachedBlocks === undefined) {
    cachedBlocks = new Map();
    for (const match of readFileSync(UPDATE, 'utf8').matchAll(/^```bash\n([\s\S]*?)^```$/gm)) {
      const text = match[1];
      const first = text.split('\n')[0];
      const name = /^# update:([a-z]+)$/.exec(first)?.[1];
      if (name !== undefined) cachedBlocks.set(name, text);
    }
  }
  return cachedBlocks;
}

function block(name: string): string {
  const text = blocks().get(name);
  assert.ok(text !== undefined, `update.md has a bash block that starts with # update:${name}`);
  return text;
}

// ---- the fixture: a fork with a second commit, and a consumer with local edits ----------------------

/** Lines 1..9 with some of them edited, so one edit falls on each side of a three-way merge. */
function numbered(edits: Partial<Record<number, string>> = {}): string {
  const lines: string[] = [];
  for (let n = 1; n <= 9; n += 1) lines.push(edits[n] ?? `line ${n}`);
  return `${lines.join('\n')}\n`;
}

/** The base commit's schema folder. `keep` adds a file no side edits. */
function baseFiles(keep: boolean): Record<string, string> {
  const files: Record<string, string> = {
    [`${DIR}/fork only`]: 'a\n',
    [`${DIR}/ours.md`]: 'a\n',
    [`${DIR}/both.md`]: 'a\n',
    [`${DIR}/merged.md`]: numbered(),
    [`${DIR}/clash.md`]: 'b\n',
    [`${DIR}/gone.md`]: 'g\n',
    [`${DIR}/mod.md`]: 'm\n',
  };
  if (keep) files[`${DIR}/kept.sh`] = '#!/bin/sh\nexit 0\n';
  return files;
}

function stamp(source: string, commit: string): string {
  return [
    '# Written by superspec-setup: the fork commit this schema copy came from.',
    '# superspec-setup reads it as the base of a three-way update. Do not edit.',
    `source: ${source}`,
    'ref: main',
    `commit: ${commit}`,
    'installed: 2026-01-01',
    '',
  ].join('\n');
}

const head = (repo: TempRepo): string => repo.git('rev-parse', 'HEAD').trim();

function commitAll(repo: TempRepo, message: string): void {
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', message);
}

/** The fork's second commit: one-sided edits, a deletion, and an addition. */
async function forkChanges(fork: TempRepo): Promise<void> {
  await fork.write(`${DIR}/fork only`, 'a2\n');
  await fork.write(`${DIR}/both.md`, 'z\n');
  await fork.write(`${DIR}/merged.md`, numbered({ 1: 'fork one' }));
  await fork.write(`${DIR}/clash.md`, 'THEIRS\n');
  await fork.write(`${DIR}/mod.md`, 'm2\n');
  await fork.write(`${DIR}/new.md`, 'n\n');
  rmSync(join(fork.dir, DIR, 'gone.md'));
}

/** The consumer's committed local edits: one-sided edits, a deletion, and an addition. */
async function oursChanges(consumer: TempRepo): Promise<void> {
  await consumer.write(`${DIR}/ours.md`, 'a2\n');
  await consumer.write(`${DIR}/both.md`, 'z\n');
  await consumer.write(`${DIR}/merged.md`, numbered({ 9: 'ours nine' }));
  await consumer.write(`${DIR}/clash.md`, 'OURS\n');
  await consumer.write(`${DIR}/mine.md`, 'i\n');
  rmSync(join(consumer.dir, DIR, 'mod.md'));
}

interface FixtureOptions {
  /** Add `kept.sh` to the base, untouched by both sides. */
  keep?: boolean;
  /** Extra base files, keyed by repository-relative path. */
  extraBase?: Record<string, string>;
  /** Apply the consumer's local edits; false is a copy of the base. */
  ours?: boolean;
  /** Replace the fork's second commit. */
  forkCommit?: (fork: TempRepo) => Promise<void>;
}

interface Fixture {
  fork: TempRepo;
  consumer: TempRepo;
  base: string;
  theirs: string;
}

async function fixture(options: FixtureOptions = {}): Promise<Fixture> {
  const files = { ...baseFiles(options.keep ?? false), ...(options.extraBase ?? {}) };
  const fork = await tempRepo({ files });
  cleanups.push(fork.cleanup);
  const base = head(fork);
  await (options.forkCommit ?? forkChanges)(fork);
  commitAll(fork, 'chore: the fork moves on');

  const consumer = await tempRepo({ files: { ...files, [`${DIR}/${STAMP}`]: stamp(fork.dir, base) } });
  cleanups.push(consumer.cleanup);
  if (options.ours ?? true) {
    await oursChanges(consumer);
    commitAll(consumer, 'chore: local edits');
  }
  return { fork, consumer, base, theirs: head(fork) };
}

// ---- reading the work area and the consumer ---------------------------------------------------------

const work = (repo: TempRepo): string => join(repo.git('rev-parse', '--absolute-git-dir').trim(), 'superspec-update');

const read = (repo: TempRepo, rel: string): string => readFileSync(join(repo.dir, rel), 'utf8');
const readWork = (repo: TempRepo, rel: string): string => readFileSync(join(work(repo), rel), 'utf8');
const appendWork = (repo: TempRepo, rel: string, text: string): void => appendFileSync(join(work(repo), rel), text);

function writeWork(repo: TempRepo, rel: string, text: string): void {
  const file = join(work(repo), rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** The `status` file as `{ path: kind }`. */
function statusOf(repo: TempRepo): Record<string, string> {
  const lines = readWork(repo, 'status').trim().split('\n');
  return Object.fromEntries(
    lines.map((line) => {
      const [kind, path] = line.split('\t');
      return [path, kind] as [string, string];
    }),
  );
}

/** The date `date +%F` gives now; only a test that writes the report before prepare reads the clock. */
const today = (): string => execFileSync('date', ['+%F'], { encoding: 'utf8' }).trim();

/** The report path of the run prepare recorded: its date and the fork commit's first 7. */
function reportPath(repo: TempRepo): string {
  return `${REPORTS}/${readWork(repo, 'date').trim()}-${readWork(repo, 'theirs-commit').trim().slice(0, 7)}.md`;
}

/** Records the report's hash as the instructions do, so `commit` can refuse a changed report. */
function recordReportHash(repo: TempRepo, report: string): void {
  const hash = repo.git('hash-object', '--no-filters', '--', report);
  writeFileSync(join(work(repo), 'report-hash'), hash);
}

async function writeReport(repo: TempRepo, body = '# Superspec update\n\nNo change rows.\n'): Promise<string> {
  const report = reportPath(repo);
  await repo.write(report, body);
  recordReportHash(repo, report);
  return report;
}

/** prepare then merge, both expected to pass. */
function start(repo: TempRepo, shell = 'bash'): void {
  ok(run(repo, 'prepare', shell), 'prepare');
  ok(run(repo, 'merge', shell), 'merge');
}

/** The owner's answers: `mod.md` stays deleted, and the clash keeps ours. */
function resolveAll(consumer: TempRepo): void {
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'OURS\n');
}

/** Rewrites and commits the stamp, so a broken stamp reaches its own check. */
async function setStamp(consumer: TempRepo, patch: { commit?: string; source?: string }): Promise<void> {
  const file = join(consumer.dir, DIR, STAMP);
  let text = readFileSync(file, 'utf8');
  if (patch.commit !== undefined) text = text.replace(/^commit: .*$/m, `commit: ${patch.commit}`);
  if (patch.source !== undefined) text = text.replace(/^source: .*$/m, `source: ${patch.source}`);
  writeFileSync(file, text);
  consumer.git('add', '--', `${DIR}/${STAMP}`);
  consumer.git('commit', '-q', '-m', 'chore: break the stamp');
}

// ---- the tests --------------------------------------------------------------------------------------

test('merge classifies every file and writes nothing in the repository', async () => {
  const { consumer } = await fixture();
  ok(run(consumer, 'prepare'), 'prepare');
  ok(run(consumer, 'merge'), 'merge');
  assert.deepEqual(statusOf(consumer), {
    'both.md': 'same-on-both',
    'clash.md': 'conflict',
    'fork only': 'from-fork',
    'gone.md': 'from-fork',
    'merged.md': 'merged',
    'mine.md': 'from-ours',
    'mod.md': 'contradiction',
    'new.md': 'from-fork',
    'ours.md': 'from-ours',
  });
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('apply refuses until each contradiction is answered and no marker is left', async () => {
  const { consumer } = await fixture();
  start(consumer);
  stops(run(consumer, 'apply'), /not answered: mod\.md/);
  appendWork(consumer, 'answered', 'mod.md\n');
  stops(run(consumer, 'apply'), /conflict markers/);
  assert.equal(consumer.git('status', '--porcelain'), '');
});

function assertContents(consumer: TempRepo): void {
  assert.equal(read(consumer, `${DIR}/fork only`), 'a2\n');
  assert.equal(read(consumer, `${DIR}/ours.md`), 'a2\n');
  assert.equal(read(consumer, `${DIR}/both.md`), 'z\n');
  assert.equal(read(consumer, `${DIR}/merged.md`), numbered({ 1: 'fork one', 9: 'ours nine' }));
  assert.equal(read(consumer, `${DIR}/clash.md`), 'OURS\n');
  assert.equal(read(consumer, `${DIR}/new.md`), 'n\n');
  assert.equal(read(consumer, `${DIR}/mine.md`), 'i\n');
  assert.equal(existsSync(join(consumer.dir, DIR, 'gone.md')), false, 'the fork deletion is applied');
  assert.equal(existsSync(join(consumer.dir, DIR, 'mod.md')), false, 'the answered deletion is applied');
}

function assertStamp(consumer: TempRepo, fork: TempRepo, theirs: string, date: string, base: string): void {
  const text = read(consumer, `${DIR}/${STAMP}`);
  assert.ok(text.includes(`\nsource: ${fork.dir}\n`), 'source is unchanged');
  assert.ok(text.includes('\nref: main\n'), 'ref is unchanged');
  assert.ok(text.includes(`\ncommit: ${theirs}\n`), 'commit is the fork commit');
  assert.ok(text.includes(`\ninstalled: ${date}\n`), 'installed is the run date');
  assert.notEqual(theirs, base);
}

function assertCommitPaths(consumer: TempRepo, report: string): void {
  const paths = consumer.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').filter(Boolean);
  for (const path of paths) {
    const inside = path.startsWith(`${DIR}/`) || path.startsWith(`${REPORTS}/`);
    assert.ok(inside, `the commit holds only the schema folder and the report: ${path}`);
  }
  assert.ok(paths.includes(report), 'the commit holds the report');
  assert.equal(consumer.git('status', '--porcelain'), 'A  staged\n', 'staged work elsewhere stays staged');
}

test('an answered update is one commit with a new stamp, and revert restores the copy', async () => {
  const { consumer, fork, base, theirs } = await fixture();
  await consumer.write('staged', 'staged\n');
  consumer.git('add', 'staged');
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const date = readWork(consumer, 'date').trim();
  const report = await writeReport(consumer);
  ok(run(consumer, 'commit'), 'commit');

  assertContents(consumer);
  assertStamp(consumer, fork, theirs, date, base);
  assertCommitPaths(consumer, report);

  consumer.git('restore', '--staged', 'staged');
  consumer.git('revert', '--no-edit', 'HEAD');
  assert.equal(consumer.git('diff', 'HEAD~2', '--', 'openspec'), '', 'the revert restores the copy');
});

interface StopCase {
  mutate: (f: Fixture) => Promise<void> | void;
  message: RegExp;
}

/** Runs prepare after `mutate`, expecting a stop and no change in `git status --porcelain --ignored`. */
async function prepareStops({ mutate, message }: StopCase): Promise<void> {
  const f = await fixture();
  await mutate(f);
  const before = f.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(f.consumer, 'prepare'), message);
  assert.equal(f.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
}

async function ignoredInFolder({ consumer }: Fixture): Promise<void> {
  appendFileSync(join(consumer.dir, '.git', 'info', 'exclude'), '*.log\n');
  appendFileSync(join(consumer.dir, DIR, 'x.log'), 'noise\n');
}

/** A commit on a fork branch that `main` does not contain. */
async function sideCommit({ fork, consumer }: Fixture): Promise<void> {
  fork.git('checkout', '-q', '-b', 'side');
  await fork.write(`${DIR}/side.md`, 's\n');
  commitAll(fork, 'chore: a side branch');
  const side = head(fork);
  fork.git('checkout', '-q', 'main');
  await setStamp(consumer, { commit: side });
}

async function linkedFile({ consumer }: Fixture): Promise<void> {
  symlinkSync('target', join(consumer.dir, DIR, 'link'));
  commitAll(consumer, 'chore: a symlink');
}

test('prepare stops without writing', async () => {
  await prepareStops({
    mutate: ({ consumer }) => rmSync(join(consumer.dir, DIR, STAMP)),
    message: /needs migration/,
  });
  await prepareStops({
    mutate: ({ consumer }) => consumer.write(`${DIR}/both.md`, 'edited\n'),
    message: /uncommitted, untracked or ignored/,
  });
  await prepareStops({ mutate: ignoredInFolder, message: /uncommitted, untracked or ignored/ });
  await prepareStops({
    mutate: ({ consumer }) => setStamp(consumer, { commit: 'abc' }),
    message: /40-character hex SHA/,
  });
  await prepareStops({
    mutate: ({ consumer }) => setStamp(consumer, { commit: '0'.repeat(40) }),
    message: /does not have the stamp commit/,
  });
  await prepareStops({
    mutate: ({ consumer }) => setStamp(consumer, { source: '/nonexistent' }),
    message: /cannot clone/,
  });
  await prepareStops({ mutate: sideCommit, message: /not in the history of main/ });
  await prepareStops({ mutate: linkedFile, message: /not a regular file/ });
});

test('a copy at the fork main is up to date', async () => {
  const { consumer, theirs } = await fixture();
  await setStamp(consumer, { commit: theirs });
  const before = head(consumer);
  const out = run(consumer, 'prepare');
  ok(out, 'prepare');
  assert.match(out.stdout, /already up to date/);
  assert.equal(existsSync(work(consumer)), false, 'no work folder is left');
  assert.equal(head(consumer), before, 'no commit is made');
});

test('prepare again drops earlier answers', async () => {
  const { consumer } = await fixture();
  start(consumer);
  appendWork(consumer, 'answered', 'mod.md\n');
  const again = run(consumer, 'prepare');
  ok(again, 'the second prepare');
  assert.match(again.stdout, /dropping 1 answers/);
  ok(run(consumer, 'merge'), 'the second merge');
  stops(run(consumer, 'apply'), /not answered: mod\.md/);
});

test('a merge that did not finish cannot be applied', async () => {
  const { consumer } = await fixture();
  ok(run(consumer, 'prepare'), 'prepare');
  stops(run(consumer, 'merge', 'bash', [failingGit()]), /git merge-file failed/);
  stops(run(consumer, 'apply'), /merge block has not finished/);
  stops(run(consumer, 'merge'), /already ran/);
});

test('a second merge refuses and keeps the resolved result', async () => {
  const { consumer } = await fixture();
  start(consumer);
  writeWork(consumer, 'result/clash.md', 'RESOLVED\n');
  stops(run(consumer, 'merge'), /already ran/);
  assert.equal(readWork(consumer, 'result/clash.md'), 'RESOLVED\n');
});

test('undo restores the repository after apply', async () => {
  const { consumer } = await fixture();
  await consumer.write('staged', 'staged\n');
  consumer.git('add', 'staged');
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  consumer.git('add', '-A', 'openspec');
  // A staged folder change is work undo did not record: it refuses until the index is clean.
  stops(run(consumer, 'undo'), /index has staged changes under openspec\/schemas\/superspec/);
  consumer.git('reset', '-q', '--', 'openspec');
  ok(run(consumer, 'undo'), 'undo');
  assert.equal(consumer.git('status', '--porcelain'), 'A  staged\n');
  stops(run(consumer, 'undo'), /nothing was applied/);
});

test('apply refuses a file the repository ignores', async () => {
  const { consumer } = await fixture();
  await consumer.write('.gitignore', 'new.md\n');
  consumer.git('add', '.gitignore');
  consumer.git('commit', '-q', '-m', 'chore: ignore new.md');
  start(consumer);
  resolveAll(consumer);
  stops(run(consumer, 'apply'), /ignore rule/);
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('CRLF checkouts update like LF ones', async () => {
  const { consumer } = await fixture({ keep: true });
  await consumer.write('.gitattributes', '* text eol=crlf\n');
  consumer.git('add', '.gitattributes');
  consumer.git('commit', '-q', '-m', 'chore: CRLF');
  rmSync(join(consumer.dir, DIR), { recursive: true });
  consumer.git('checkout', '--', DIR);
  assert.match(read(consumer, `${DIR}/clash.md`), /\r\n/, 'the checkout is CRLF');

  ok(run(consumer, 'prepare'), 'prepare');
  ok(run(consumer, 'merge'), 'merge');
  assert.deepEqual(statusOf(consumer), {
    'both.md': 'same-on-both',
    'clash.md': 'conflict',
    'fork only': 'from-fork',
    'gone.md': 'from-fork',
    'kept.sh': 'unchanged',
    'merged.md': 'merged',
    'mine.md': 'from-ours',
    'mod.md': 'contradiction',
    'new.md': 'from-fork',
    'ours.md': 'from-ours',
  });
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'a\r\n<<<<<<< ours\r\nx\r\n||||||| base\r\ny\r\n>>>>>>> theirs\r\n');
  stops(run(consumer, 'apply'), /conflict markers/);
  // A CRLF separator token, with no labelled line, is a leftover marker too.
  writeWork(consumer, 'result/clash.md', 'a\r\n======= superspec conflict\r\nb\r\n');
  stops(run(consumer, 'apply'), /conflict markers/);

  // Resolve and apply: only changed files are written, so the untouched CRLF file stays CRLF.
  writeWork(consumer, 'result/clash.md', 'OURS\n');
  ok(run(consumer, 'apply'), 'apply');
  assert.match(read(consumer, `${DIR}/kept.sh`), /\r\n/, 'the untouched file keeps its checkout endings');
  const oursDir = join(work(consumer), 'ours');
  const review = spawnSync(
    'git',
    ['diff', '--no-index', '--ignore-cr-at-eol', '--', oursDir, join(consumer.dir, DIR)],
    { cwd: consumer.dir, encoding: 'utf8' },
  );
  assert.equal(review.status, 1, 'the stamp still differs');
  assert.doesNotMatch(review.stdout, /kept\.sh/, 'the untouched CRLF file does not show as changed');

  await writeReport(consumer);
  ok(run(consumer, 'commit'), 'commit');
  // Git stores the result normalized: every committed blob equals the LF result.
  assert.equal(consumer.git('show', `HEAD:${DIR}/kept.sh`), '#!/bin/sh\nexit 0\n', 'the untouched blob is LF');
  assert.equal(consumer.git('show', `HEAD:${DIR}/clash.md`), 'OURS\n', 'the resolved blob is LF');
  assert.equal(consumer.git('show', `HEAD:${DIR}/merged.md`), numbered({ 1: 'fork one', 9: 'ours nine' }));
});

test('a fork that moved outside the schema folder still gets a new stamp', async () => {
  const { consumer, theirs } = await fixture({
    ours: false,
    forkCommit: (fork) => fork.write('README.md', '# the fork moved on\n'),
  });
  start(consumer);
  for (const [path, kind] of Object.entries(statusOf(consumer))) assert.equal(kind, 'unchanged', path);
  ok(run(consumer, 'apply'), 'apply');
  assert.equal(consumer.git('status', '--porcelain'), ` M ${DIR}/${STAMP}\n`, 'only the stamp changes');
  await writeReport(consumer);
  assert.doesNotMatch(read(consumer, reportPath(consumer)), /taken from ours/, 'an identical copy has no change rows');
  ok(run(consumer, 'commit'), 'commit');
  assert.equal(
    consumer.git('log', '-1', '--format=%s').trim(),
    `chore: update the Superspec schema to ${theirs.slice(0, 7)}`,
  );
});

test('an unrelated commit during review does not block commit or undo', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await consumer.write('other.txt', 'other\n');
  consumer.git('add', 'other.txt');
  consumer.git('commit', '-q', '-m', 'chore: other work');
  await writeReport(consumer);
  ok(run(consumer, 'commit'), 'commit');
});

test('apply leaves unchanged files alone and refuses an ignored report', async () => {
  const { consumer } = await fixture({ keep: true });
  const kept = join(consumer.dir, DIR, 'kept.sh');
  chmodSync(kept, 0o755);
  consumer.git('add', '--', `${DIR}/kept.sh`);
  consumer.git('commit', '-q', '-m', 'chore: an executable file');
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  assert.equal(statSync(kept).mode & 0o777, 0o755, 'the unchanged file keeps its mode');
  assert.equal(consumer.git('status', '--porcelain', '--', `${DIR}/kept.sh`), '', 'it is not rewritten');

  const second = await fixture();
  await second.consumer.write('openspec/.gitignore', 'superspec-updates/\n');
  second.consumer.git('add', 'openspec/.gitignore');
  second.consumer.git('commit', '-q', '-m', 'chore: ignore the reports');
  start(second.consumer);
  resolveAll(second.consumer);
  stops(run(second.consumer, 'apply'), /ignore rule/);
  assert.equal(second.consumer.git('status', '--porcelain'), '');
});

test('the blocks run under sh too', async () => {
  const { consumer } = await fixture();
  start(consumer, 'sh');
  resolveAll(consumer);
  ok(run(consumer, 'apply', 'sh'), 'apply');
  await writeReport(consumer);
  ok(run(consumer, 'commit', 'sh'), 'commit');
});

test('apply refuses a report path that is already taken', async () => {
  const { consumer, theirs } = await fixture();
  // The report must be there before prepare records the date, so read the clock here.
  const report = `${REPORTS}/${today()}-${theirs.slice(0, 7)}.md`;
  await consumer.write(report, '# an earlier report\n');
  consumer.git('add', '--', report);
  consumer.git('commit', '-q', '-m', 'chore: an earlier report');
  start(consumer);
  resolveAll(consumer);
  stops(run(consumer, 'apply'), /report path is already taken/);
  assert.equal(read(consumer, report), '# an earlier report\n', 'the earlier report is unchanged');
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('apply refuses a report path that is staged but deleted', async () => {
  const { consumer } = await fixture();
  start(consumer);
  const report = reportPath(consumer);
  await consumer.write(report, '# an earlier report\n');
  consumer.git('add', '--', report);
  rmSync(join(consumer.dir, report));
  resolveAll(consumer);
  stops(run(consumer, 'apply'), /report path is already taken/);
  assert.match(consumer.git('status', '--porcelain', '--', report), /^AD /, 'the staged report is untouched');
});

test('apply refuses a dangling symlink at the report path', async () => {
  const { consumer } = await fixture();
  start(consumer);
  const report = reportPath(consumer);
  mkdirSync(dirname(join(consumer.dir, report)), { recursive: true });
  symlinkSync('missing', join(consumer.dir, report));
  resolveAll(consumer);
  stops(run(consumer, 'apply'), /report path is already taken/);
});

test('an incoming ignore rule does not drop a result file', async () => {
  const { consumer } = await fixture({
    // The fork adds an ignore rule and the file it hides, staged by force, as a fork can.
    forkCommit: async (fork) => {
      await forkChanges(fork);
      await fork.write(`${DIR}/.gitignore`, 'new.md\n');
      fork.git('add', '-f', '--', `${DIR}/new.md`);
    },
  });
  start(consumer);
  resolveAll(consumer);
  const out = run(consumer, 'apply');
  stops(out, /ignore rule/);
  assert.match(out.stderr, /run the undo block/);
  // Writing the report and committing must not bypass the post-copy check.
  await writeReport(consumer);
  stops(run(consumer, 'commit'), /ignore rule/);
  ok(run(consumer, 'undo'), 'undo');
  assert.equal(consumer.git('status', '--porcelain'), '');
  assert.equal(existsSync(join(consumer.dir, DIR, '.gitignore')), false, 'the incoming ignore rule is gone');
  assert.equal(existsSync(join(consumer.dir, DIR, 'new.md')), false, 'the file it hid is gone');
});

test('commit refuses an ignore rule added after apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  await consumer.write(`${DIR}/.gitignore`, 'new.md\n');
  stops(run(consumer, 'commit'), /ignore rule/);
  // The late ignore rule is work added after apply: undo refuses and leaves it.
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  rmSync(join(consumer.dir, DIR, '.gitignore'));
  ok(run(consumer, 'undo'), 'undo');
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('merge refuses to publish a status it could not append', async () => {
  const { consumer } = await fixture();
  ok(run(consumer, 'prepare'), 'prepare');
  stops(run(consumer, 'merge', 'bash', [failingTee()]), /cannot record the status/);
  assert.equal(existsSync(join(work(consumer), 'status')), false, 'no status is published');
});

test('a leftover separator token stops apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'OURS\n======= superspec conflict\nTHEIRS\n');
  stops(run(consumer, 'apply'), /conflict markers/);
});

test('a leftover separator token before a blank line stops apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'OURS\n======= superspec conflict\n\nTHEIRS\n');
  stops(run(consumer, 'apply'), /conflict markers/);
});

test('a setext heading in a merged file is not a conflict marker', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  writeWork(consumer, 'result/merged.md', 'Title\n=======\nbody\n');
  ok(run(consumer, 'apply'), 'apply');
});

test('a setext heading in a resolved conflict is not a conflict marker', async () => {
  const { consumer } = await fixture();
  start(consumer);
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'Title\n=======\n\nbody\n');
  ok(run(consumer, 'apply'), 'apply');
});

test('a setext heading followed by a paragraph is not a conflict marker', async () => {
  const { consumer } = await fixture();
  start(consumer);
  appendWork(consumer, 'answered', 'mod.md\n');
  writeWork(consumer, 'result/clash.md', 'Title\n=======\nParagraph\n');
  ok(run(consumer, 'apply'), 'apply');
});

test('merge marks every separator in a conflict, a base heading underline too', async () => {
  const { consumer } = await fixture({
    extraBase: { [`${DIR}/setext.md`]: 'Title\n=======\n\nalpha\n' },
    forkCommit: async (fork) => {
      await forkChanges(fork);
      await fork.write(`${DIR}/setext.md`, '# THEIRS heading\n\nalpha\n');
    },
  });
  await consumer.write(`${DIR}/setext.md`, '# OURS heading\n\nalpha\n');
  commitAll(consumer, 'chore: rewrite the heading');
  start(consumer);

  const result = readWork(consumer, 'result/setext.md');
  assert.match(result, /^======= superspec conflict$/m, 'the separator carries the token');
  assert.doesNotMatch(result, /^=======$/m, 'no bare separator is left in the result');
  assert.match(result, /^Title\n(======= superspec conflict\n){2}/m, 'the base heading underline is tokenized too');
});

test('merge keeps an unterminated last line unterminated', async () => {
  const { consumer } = await fixture({
    extraBase: { [`${DIR}/tail.md`]: 'one\ntwo\nthree\nfour' },
    forkCommit: async (fork) => {
      await forkChanges(fork);
      await fork.write(`${DIR}/tail.md`, 'THEIRS one\ntwo\nthree\nfour');
    },
  });
  await consumer.write(`${DIR}/tail.md`, 'OURS one\ntwo\nthree\nfour');
  commitAll(consumer, 'chore: an unterminated tail');
  start(consumer);

  const result = readWork(consumer, 'result/tail.md');
  assert.match(result, /^======= superspec conflict$/m, 'the separator carries the token');
  assert.equal(result.endsWith('\n'), false, 'the unterminated last line stays unterminated');
});

test('apply refuses a report a later commit added and the index deleted', async () => {
  const { consumer } = await fixture();
  start(consumer);
  const report = reportPath(consumer);
  await consumer.write(report, '# an earlier report\n');
  consumer.git('add', '--', report);
  consumer.git('commit', '-q', '-m', 'chore: an earlier report');
  consumer.git('rm', '-q', '--', report);
  assert.match(consumer.git('status', '--porcelain', '--', report), /^D {2}/, 'the worktree and index are vacant');
  resolveAll(consumer);
  stops(run(consumer, 'apply'), /report path is already taken/);
});

test('commit and undo stop when a changed file is edited after apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  const before = head(consumer);
  await consumer.write(`${DIR}/merged.md`, 'late\n');
  stops(run(consumer, 'commit'), /schema folder changed after apply/);
  assert.equal(read(consumer, `${DIR}/merged.md`), 'late\n', 'the late edit is neither committed nor reverted');
  assert.equal(head(consumer), before, 'nothing was committed');
  assert.equal(consumer.git('status', '--porcelain', '--', report), `?? ${report}\n`, 'the report is still untracked');
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  assert.equal(read(consumer, `${DIR}/merged.md`), 'late\n', 'undo leaves the late edit');
});

test('commit and undo stop when an ignored file appears after apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  appendFileSync(join(consumer.dir, '.git', 'info', 'exclude'), 'late.txt\n');
  await consumer.write(`${DIR}/late.txt`, 'late\n');
  assert.equal(consumer.git('status', '--porcelain', '--', `${DIR}/late.txt`), '', 'the late file is ignored');
  stops(run(consumer, 'commit'), /schema folder changed after apply/);
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  assert.equal(read(consumer, `${DIR}/late.txt`), 'late\n', 'undo leaves the late ignored file');
});

test('commit and undo stop when a mode or an empty folder changes after apply', async () => {
  const { consumer } = await fixture({ keep: true });
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  const kept = join(consumer.dir, DIR, 'kept.sh');
  chmodSync(kept, 0o755);
  stops(run(consumer, 'commit'), /schema folder changed after apply/);
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  chmodSync(kept, 0o644);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  stops(run(consumer, 'commit'), /schema folder changed after apply/);
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  assert.equal(read(consumer, `${DIR}/kept.sh`), '#!/bin/sh\nexit 0\n', 'undo leaves the work added after apply');
});

test('commit refuses a report edited after its hash was recorded', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  const before = head(consumer);
  await consumer.write(report, '# rewritten after the hash\n');
  stops(run(consumer, 'commit'), /report changed after it was shown/);
  assert.equal(read(consumer, report), '# rewritten after the hash\n', 'the report is left as the owner wrote it');
  assert.equal(head(consumer), before, 'nothing was committed');
});

test('commit and undo stop when the report is staged with different bytes', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  const recorded = read(consumer, report);
  await consumer.write(report, '# a staged edit\n');
  consumer.git('add', '--', report);
  await consumer.write(report, recorded);
  stops(run(consumer, 'commit'), /index has staged changes to/);
  stops(run(consumer, 'undo'), /index has staged changes to/);
  assert.equal(read(consumer, report), recorded, 'the recorded bytes are still the worktree copy');
});

test('apply refuses a symlinked report folder', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  mkdirSync(join(consumer.dir, 'elsewhere'), { recursive: true });
  symlinkSync('../../elsewhere', join(consumer.dir, REPORTS));
  const before = consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(consumer, 'apply'), /report must stay inside the checkout/);
  assert.equal(consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
});

test('commit refuses a report folder replaced by a symlink after apply', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  // The report is written between apply and commit, so a link swapped in after apply must still stop the commit.
  renameSync(join(consumer.dir, REPORTS), join(consumer.dir, 'openspec', 'elsewhere'));
  symlinkSync('elsewhere', join(consumer.dir, REPORTS));
  const before = consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(consumer, 'commit'), /report must stay inside the checkout/);
  assert.equal(consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
});

test('the report block writes the draft and records its hash', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const body = '# Superspec update\n\n| a | b | c | d | - |\n';
  writeWork(consumer, 'report.md', body);
  ok(run(consumer, 'report'), 'report');
  const report = reportPath(consumer);
  assert.equal(read(consumer, report), body);
  assert.equal(
    readWork(consumer, 'report-hash').trim(),
    consumer.git('hash-object', '--no-filters', '--', report).trim(),
    'the block records the hash',
  );
});

test('the report block stops before writing when the report folder is a symlink', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  writeWork(consumer, 'report.md', '# a draft\n');
  mkdirSync(join(consumer.dir, 'openspec', 'elsewhere'), { recursive: true });
  symlinkSync('elsewhere', join(consumer.dir, REPORTS));
  const report = reportPath(consumer);
  const before = consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(consumer, 'report'), /report cannot be written inside the checkout/);
  const name = report.split('/').at(-1) ?? '';
  assert.equal(existsSync(join(consumer.dir, 'openspec', 'elsewhere', name)), false, 'nothing is written');
  assert.equal(consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
});

test('the report block refuses a report it did not write', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  writeWork(consumer, 'report.md', '# a draft\n');
  const report = reportPath(consumer);
  await consumer.write(report, '# an earlier report\n');
  stops(run(consumer, 'report'), /report path is already taken/);
  assert.equal(read(consumer, report), '# an earlier report\n', 'the earlier report is kept');
});

test('the report block replaces a report whose recorded hash matches', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  writeWork(consumer, 'report.md', '# the fixed report\n');
  ok(run(consumer, 'report'), 'report');
  assert.equal(read(consumer, report), '# the fixed report\n', 'the matching report is replaced from the draft');
  assert.equal(
    readWork(consumer, 'report-hash').trim(),
    consumer.git('hash-object', '--no-filters', '--', report).trim(),
  );
});

test('the report block stops when openspec is a symlink', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  writeWork(consumer, 'report.md', '# a draft\n');
  renameSync(join(consumer.dir, 'openspec'), join(consumer.dir, 'openspec-real'));
  symlinkSync('openspec-real', join(consumer.dir, 'openspec'));
  const before = consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(consumer, 'report'), /openspec is not a plain folder/);
  assert.equal(consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
});

test('the report block keeps the old report when the draft is unreadable', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  writeWork(consumer, 'report.md', '# a new report\n');
  stops(run(consumer, 'report', 'bash', [failingDraftCat()]), /cannot read the report draft/);
  assert.equal(read(consumer, report), '# Superspec update\n\nNo change rows.\n', 'the old report is kept');
});

test('the report block stops when the leaf becomes a directory symlink', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  writeWork(consumer, 'report.md', '# the fixed report\n');
  stops(run(consumer, 'report', 'bash', [directorySymlinkAfterCopy()]), /became a folder/);
  assert.deepEqual(readdirSync(join(consumer.dir, 'escaped')), [], 'nothing is written outside');
  assert.equal(existsSync(join(work(consumer), 'report.old')), false, 'the backup is removed on refusal');
});

test('the report block leaves a report written while replacing it', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  writeWork(consumer, 'report.md', '# the fixed report\n');
  stops(run(consumer, 'report', 'bash', [intrudingCat()]), /the report path was taken while writing/);
  assert.equal(read(consumer, report), 'a report another process wrote\n', 'the new report is left alone');
  assert.equal(
    readWork(consumer, 'report.old'),
    '# Superspec update\n\nNo change rows.\n',
    'the old report is kept in report.old',
  );
});

test('merge stops when a file and a folder collide', async () => {
  const { consumer } = await fixture({
    forkCommit: (fork) => fork.write(`${DIR}/templates/example/step.md`, 's\n'),
  });
  await consumer.write(`${DIR}/templates/example`, 'a file\n');
  commitAll(consumer, 'chore: a file where the fork has a folder');
  ok(run(consumer, 'prepare'), 'prepare');
  stops(run(consumer, 'merge'), /disagree about whether templates\/example is a file or a folder/);
  assert.equal(existsSync(join(work(consumer), 'status')), false, 'no status is published');
  assert.equal(consumer.git('status', '--porcelain'), '', 'the repository is untouched');
});

test('merge accepts a layout both sides agreed on', async () => {
  const { consumer } = await fixture({
    extraBase: { [`${DIR}/templates/example`]: 'a file\n' },
    forkCommit: async (fork) => {
      await forkChanges(fork);
      rmSync(join(fork.dir, DIR, 'templates/example'));
      await fork.write(`${DIR}/templates/example/step.md`, 's\n');
    },
  });
  rmSync(join(consumer.dir, DIR, 'templates/example'));
  await consumer.write(`${DIR}/templates/example/step.md`, 's\n');
  commitAll(consumer, 'chore: the same layout change');
  ok(run(consumer, 'prepare'), 'prepare');
  ok(run(consumer, 'merge'), 'merge');
  assert.equal(
    statSync(join(work(consumer), 'result', 'templates', 'example')).isDirectory(),
    true,
    'the base-only file is deleted by both sides and the folder takes its place',
  );
  assert.equal(readWork(consumer, 'result/templates/example/step.md'), 's\n', 'the folder is in the result');
});

test('merge accepts a file replacing a folder both sides deleted', async () => {
  const { consumer } = await fixture({
    extraBase: { [`${DIR}/templates/example/step.md`]: 's\n' },
    forkCommit: async (fork) => {
      await forkChanges(fork);
      rmSync(join(fork.dir, DIR, 'templates/example'), { recursive: true, force: true });
      await fork.write(`${DIR}/templates/example`, 'a file\n');
    },
  });
  rmSync(join(consumer.dir, DIR, 'templates/example'), { recursive: true, force: true });
  await consumer.write(`${DIR}/templates/example`, 'a file\n');
  commitAll(consumer, 'chore: the same layout change');
  ok(run(consumer, 'prepare'), 'prepare');
  ok(run(consumer, 'merge'), 'merge');
  assert.equal(readWork(consumer, 'result/templates/example'), 'a file\n', 'the file is in the result');
  assert.equal(
    existsSync(join(work(consumer), 'result', 'templates', 'example', 'step.md')),
    false,
    'the base-only descendant is deleted by both sides',
  );
});

test('merge refuses when the last-byte probe fails', async () => {
  const { consumer } = await fixture();
  ok(run(consumer, 'prepare'), 'prepare');
  stops(run(consumer, 'merge', 'bash', [failingOd()]), /cannot read/);
  assert.equal(existsSync(join(work(consumer), 'status')), false, 'no status is published');
});

test('merge refuses when the last-byte read fails before od', async () => {
  const { consumer } = await fixture();
  ok(run(consumer, 'prepare'), 'prepare');
  stops(run(consumer, 'merge', 'bash', [failingTail()]), /cannot read/);
  assert.equal(existsSync(join(work(consumer), 'status')), false, 'no status is published');
});

test('merge keeps every trailing newline in a conflict file', async () => {
  const { consumer } = await fixture({
    extraBase: { [`${DIR}/multi.md`]: 'one\ntwo\n\n' },
    forkCommit: async (fork) => {
      await forkChanges(fork);
      await fork.write(`${DIR}/multi.md`, 'THEIRS\ntwo\n\n');
    },
  });
  await consumer.write(`${DIR}/multi.md`, 'OURS\ntwo\n\n');
  commitAll(consumer, 'chore: a multi-newline conflict');
  start(consumer);
  const result = readWork(consumer, 'result/multi.md');
  assert.match(result, /^======= superspec conflict$/m, 'the separator carries the token');
  assert.equal(result.endsWith('two\n\n'), true, 'both trailing newlines survive');
  assert.equal(result.endsWith('\n\n\n'), false, 'nothing is added');
});

test('a changed local file gives a report row even when the fork schema is unchanged', async () => {
  const { consumer } = await fixture({
    ours: false,
    forkCommit: (fork) => fork.write('README.md', '# the fork moved on\n'),
  });
  await consumer.write(`${DIR}/ours.md`, 'a2\n');
  commitAll(consumer, 'chore: one local edit');
  start(consumer);
  const status = statusOf(consumer);
  assert.equal(status['ours.md'], 'from-ours', 'a local edit is a change');
  assert.equal(status['gone.md'], 'unchanged', 'an untouched file is unchanged');
  // Every status that is not `unchanged` needs a report row; this copy has exactly one.
  assert.deepEqual(
    Object.entries(status)
      .filter(([, kind]) => kind !== 'unchanged')
      .map(([path]) => path),
    ['ours.md'],
    'the local edit is the only change',
  );
  ok(run(consumer, 'apply'), 'apply');
  const row = '| ours.md | a2 | taken from ours | ours.md | - |';
  const report = await writeReport(
    consumer,
    [
      '# Superspec update',
      '',
      "| Source file | Change | Kind | Destination file | Owner's answer |",
      '|---|---|---|---|---|',
      row,
      '',
    ].join('\n'),
  );
  assert.ok(read(consumer, report).split('\n').includes(row), 'the local edit has its full row');
  ok(run(consumer, 'commit'), 'commit');
});

test('undo stops when the report path is in a later commit', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  consumer.git('add', '--', report);
  consumer.git('commit', '-q', '-m', 'chore: add the report');
  const before = consumer.git('status', '--porcelain', '--untracked-files=all', '--', DIR);
  stops(run(consumer, 'undo'), /report path exists in a commit/);
  assert.equal(
    consumer.git('status', '--porcelain', '--untracked-files=all', '--', DIR),
    before,
    'nothing is restored',
  );
  assert.equal(read(consumer, report), '# Superspec update\n\nNo change rows.\n', 'the report is kept');
  assert.equal(read(consumer, `${DIR}/clash.md`), 'OURS\n', 'the applied result is still in place');
});

test('snapshot re-records an owner-approved fix so commit accepts it', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  await consumer.write(`${DIR}/merged.md`, 'fixed\n');
  stops(run(consumer, 'commit'), /schema folder changed after apply/);
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  writeWork(
    consumer,
    'report.md',
    [
      '# Superspec update',
      '',
      "| Source file | Change | Kind | Destination file | Owner's answer |",
      '|---|---|---|---|---|',
      '| merged.md | the check fix | taken from ours | merged.md | approved |',
      '',
    ].join('\n'),
  );
  ok(run(consumer, 'report'), 'report');
  appendWork(consumer, 'approved', `${DIR}/merged.md\n`);
  ok(run(consumer, 'snapshot'), 'snapshot');
  ok(run(consumer, 'commit'), 'commit');
  assert.equal(consumer.git('show', `HEAD:${DIR}/merged.md`), 'fixed\n', 'the approved fix is committed');
});

test('snapshot re-records an owner-approved fix so undo restores it', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  const original = read(consumer, `${DIR}/merged.md`);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  await consumer.write(`${DIR}/merged.md`, 'fixed\n');
  stops(run(consumer, 'undo'), /schema folder changed after apply/);
  appendWork(consumer, 'approved', `${DIR}/merged.md\n`);
  ok(run(consumer, 'snapshot'), 'snapshot');
  ok(run(consumer, 'undo'), 'undo');
  assert.equal(read(consumer, `${DIR}/merged.md`), original, 'undo restores the copy the update started from');
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('snapshot refuses an unapproved change and accepts an approved one', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  stops(run(consumer, 'snapshot'), /unapproved change: openspec\/schemas\/superspec\/late-empty/);
  appendWork(consumer, 'approved', `${DIR}/late-empty\n`);
  ok(run(consumer, 'snapshot'), 'snapshot');
  ok(run(consumer, 'commit'), 'commit');
  const paths = consumer.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').filter(Boolean);
  for (const path of paths) {
    assert.ok(
      path.startsWith(`${DIR}/`) || path.startsWith(`${REPORTS}/`),
      `the commit holds only the schema folder and the report: ${path}`,
    );
  }
});

test('snapshot stops when the drift comparison fails', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  appendWork(consumer, 'approved', `${DIR}/late-empty\n`);
  const applied = readWork(consumer, 'applied-manifest');
  stops(run(consumer, 'snapshot', 'bash', [failingComm()]), /cannot compare the applied result/);
  assert.equal(readWork(consumer, 'applied-manifest'), applied, 'the applied manifest is unchanged');
  assert.equal(readWork(consumer, 'approved'), `${DIR}/late-empty\n`, 'the approvals are not consumed');
});

test('snapshot stops when the drift file cannot be read', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  appendWork(consumer, 'approved', `${DIR}/late-empty\n`);
  const applied = readWork(consumer, 'applied-manifest');
  stops(run(consumer, 'snapshot', 'bash', [vanishingComm()]), /cannot read the drift/);
  assert.equal(readWork(consumer, 'applied-manifest'), applied, 'the applied manifest is unchanged');
});

test('snapshot stops when it cannot read the whole drift', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  appendWork(consumer, 'approved', `${DIR}/late-empty\n`);
  const applied = readWork(consumer, 'applied-manifest');
  stops(run(consumer, 'snapshot', 'bash', [overcountingWc()]), /cannot read the whole drift/);
  assert.equal(readWork(consumer, 'applied-manifest'), applied, 'the applied manifest is unchanged');
});

test('snapshot stops when it cannot consume the approvals', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  mkdirSync(join(consumer.dir, DIR, 'late-empty'));
  appendWork(consumer, 'approved', `${DIR}/late-empty\n`);
  const applied = readWork(consumer, 'applied-manifest');
  stops(run(consumer, 'snapshot', 'bash', [failingApprovedMove()]), /cannot consume the approvals/);
  assert.equal(readWork(consumer, 'applied-manifest'), applied, 'the old manifest is still applied');
  assert.equal(readWork(consumer, 'approved'), `${DIR}/late-empty\n`, 'the approvals are still there to be consumed');
});

test('snapshot consumes approvals so the same path needs fresh approval', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  await consumer.write(`${DIR}/merged.md`, 'first fix\n');
  appendWork(consumer, 'approved', `${DIR}/merged.md\n`);
  ok(run(consumer, 'snapshot'), 'snapshot');
  assert.equal(existsSync(join(work(consumer), 'approved')), false, 'the approvals are consumed');
  await consumer.write(`${DIR}/merged.md`, 'second fix\n');
  stops(run(consumer, 'snapshot'), /unapproved change: openspec\/schemas\/superspec\/merged\.md/);
  appendWork(consumer, 'approved', `${DIR}/merged.md\n`);
  ok(run(consumer, 'snapshot'), 'the second snapshot');
});

test('commit checks ignore rules for a file an approved fix added', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  appendFileSync(join(consumer.dir, '.git', 'info', 'exclude'), 'late.md\n');
  await consumer.write(`${DIR}/late.md`, 'late\n');
  assert.equal(consumer.git('status', '--porcelain', '--', `${DIR}/late.md`), '', 'the late file is ignored');
  appendWork(consumer, 'approved', `${DIR}/late.md\n`);
  ok(run(consumer, 'snapshot'), 'snapshot');
  stops(run(consumer, 'commit'), /ignore rule/);
});

test('undo refuses a report this run did not record', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = reportPath(consumer);
  await consumer.write(report, '# a report this run did not write\n');
  stops(run(consumer, 'undo'), /report was not written by this run/);
  assert.equal(read(consumer, report), '# a report this run did not write\n', 'the foreign report is kept');
});

test('undo refuses a report replaced by a symlink', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  const copy = join(work(consumer), 'report-copy');
  writeFileSync(copy, read(consumer, report));
  rmSync(join(consumer.dir, report));
  symlinkSync(copy, join(consumer.dir, report));
  stops(run(consumer, 'undo'), /is a symlink; inspect it/);
});

test('undo stops when openspec is a symlink', async () => {
  const { consumer } = await fixture();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  const report = await writeReport(consumer);
  renameSync(join(consumer.dir, 'openspec'), join(consumer.dir, 'openspec-real'));
  symlinkSync('openspec-real', join(consumer.dir, 'openspec'));
  stops(run(consumer, 'undo'), /openspec is not a plain folder/);
  assert.equal(read(consumer, report), '# Superspec update\n\nNo change rows.\n', 'the report is kept');
  assert.equal(read(consumer, `${DIR}/clash.md`), 'OURS\n', 'the applied result is still in place');
});

// ---- the lifecycle step's commit and restore ---------------------------------------------------------

const CONFIG = 'openspec/config.yaml';
const REGISTERED = 'schema: superspec\nlifecycle: {}\n';

const withConfig = (): Promise<Fixture> => fixture({ extraBase: { [CONFIG]: 'schema: superspec\n' } });

test('update:register commits the config alone', async () => {
  const { consumer } = await withConfig();
  start(consumer);
  resolveAll(consumer);
  ok(run(consumer, 'apply'), 'apply');
  await writeReport(consumer);
  ok(run(consumer, 'commit'), 'commit');
  await consumer.write(CONFIG, REGISTERED);
  await consumer.write('staged', 'staged\n');
  consumer.git('add', 'staged');
  ok(run(consumer, 'register'), 'register');
  assert.equal(consumer.git('log', '-1', '--format=%s').trim(), 'chore: register the Superspec apply-completed action');
  assert.equal(consumer.git('show', '--name-only', '--format=', 'HEAD').trim(), CONFIG);
  assert.equal(consumer.git('status', '--porcelain'), 'A  staged\n', 'other staged work stays staged');
});

test('update:unregister restores the config', async () => {
  const { consumer } = await withConfig();
  await consumer.write(CONFIG, REGISTERED);
  ok(run(consumer, 'unregister'), 'unregister');
  assert.equal(consumer.git('status', '--porcelain', '--', CONFIG), '');
});
