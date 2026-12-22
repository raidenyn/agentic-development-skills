// superspec-setup's migrate mode (design D1-D6): the seven marked shell blocks of references/migrate.md,
// run as the skill runs them, from inside a temp consumer repository. The schema folder, the stamp,
// the fork and every edit are real files and real commits; nothing is mocked but `openspec`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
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
const MIGRATE = join(ROOT, 'modules', 'onboarding', 'skills', 'superspec-setup', 'references', 'migrate.md');
const UPDATE = join(ROOT, 'modules', 'onboarding', 'skills', 'superspec-setup', 'references', 'update.md');
const DIR = 'openspec/schemas/superspec';
const STAMP = '.superspec-source.yaml';
const REPORTS = 'openspec/superspec-updates';
const CONFIG = 'openspec/config.yaml';
const CONFIG_TEXT = 'schema: superspec\n';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** A temp folder removed after the run; for the PATH stub. */
function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(async () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

let stubBin: string | undefined;

/** The `openspec` stub: validate passes unless `STUB_VALIDATE_FAILS=1`. */
function bin(): string {
  if (stubBin === undefined) {
    stubBin = scratch('superspec-bin-');
    const body = '#!/bin/sh\nif [ "$STUB_VALIDATE_FAILS" = 1 ]; then exit 1; fi\nexit 0\n';
    writeFileSync(join(stubBin, 'openspec'), body, { mode: 0o755 });
  }
  return stubBin;
}

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs one block of `file` on stdin, from inside `repo`, as the skill runs it. */
function runBlock(repo: TempRepo, file: string, name: string, env: Record<string, string> = {}, shell = 'bash'): Ran {
  const path = [bin(), process.env.PATH ?? ''].join(':');
  return spawnSync(shell, ['-s'], {
    input: blockOf(file, name),
    cwd: repo.dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: path, ...env },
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

const blockCache = new Map<string, Map<string, string>>();

/** The ```` ```bash ```` fences of `file`, keyed by their `# <prefix>:<name>` first line. */
function blocks(file: string, prefix: string): Map<string, string> {
  const key = `${file}#${prefix}`;
  let found = blockCache.get(key);
  if (found === undefined) {
    found = new Map();
    for (const match of readFileSync(file, 'utf8').matchAll(/^```bash\n([\s\S]*?)^```$/gm)) {
      const text = match[1];
      const name = new RegExp(`^# ${prefix}:([a-z]+)$`).exec(text.split('\n')[0])?.[1];
      if (name !== undefined) found.set(name, text);
    }
    blockCache.set(key, found);
  }
  return found;
}

function blockOf(file: string, name: string): string {
  const prefix = file === UPDATE ? 'update' : 'migrate';
  const text = blocks(file, prefix).get(name);
  assert.ok(text !== undefined, `${file} has a bash block that starts with # ${prefix}:${name}`);
  return text;
}

const run = (repo: TempRepo, name: string, env: Record<string, string> = {}, shell = 'bash'): Ran =>
  runBlock(repo, MIGRATE, name, env, shell);

const runUpdate = (repo: TempRepo, name: string): Ran => runBlock(repo, UPDATE, name);

// ---- the fixture: a fork with a second commit, and a consumer with local edits -----------------------

const baseFiles: Record<string, string> = {
  [`${DIR}/a.md`]: 'a\n',
  [`${DIR}/fork only`]: 'x\n',
  [`${DIR}/gone.md`]: 'g\n',
};

const stamp = (source: string, commit: string): string =>
  [
    '# Written by superspec-setup: the fork commit this schema copy came from.',
    '# superspec-setup reads it as the base of a three-way update. Do not edit.',
    `source: ${source}`,
    'ref: main',
    `commit: ${commit}`,
    'installed: 2026-01-01',
    '',
  ].join('\n');

function commitAll(repo: TempRepo, message: string): void {
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', message);
}

/** The fork's second commit: one edit, one deletion, and two additions, one in a new subfolder. */
async function forkChanges(fork: TempRepo): Promise<void> {
  await fork.write(`${DIR}/a.md`, 'a2\n');
  rmSync(join(fork.dir, DIR, 'gone.md'));
  await fork.write(`${DIR}/new.md`, 'n\n');
  await fork.write(`${DIR}/sub/new file.md`, 's\n');
}

interface Fixture {
  fork: TempRepo;
  consumer: TempRepo;
  base: string;
  theirs: string;
}

interface FixtureOptions {
  /** Add the consumer's local commit; false is a copy of the fork's first commit. */
  local?: boolean;
  /** Extra files committed in the consumer's first commit. */
  consumerFiles?: Record<string, string>;
  /** Extra files the fork's second commit adds. */
  forkFiles?: Record<string, string>;
}

async function fixture(options: FixtureOptions = {}): Promise<Fixture> {
  const fork = await tempRepo({ files: baseFiles });
  cleanups.push(fork.cleanup);
  const base = fork.git('rev-parse', 'HEAD').trim();
  await forkChanges(fork);
  for (const [rel, text] of Object.entries(options.forkFiles ?? {})) await fork.write(rel, text);
  commitAll(fork, 'chore: the fork moves on');

  const consumer = await tempRepo({
    files: {
      ...baseFiles,
      'AGENTS.md': '# repository rules\n',
      [CONFIG]: CONFIG_TEXT,
      ...(options.consumerFiles ?? {}),
    },
  });
  cleanups.push(consumer.cleanup);
  if (options.local ?? true) {
    await consumer.write(`${DIR}/a.md`, 'mine\n');
    await consumer.write(`${DIR}/local.md`, 'l\n');
    commitAll(consumer, 'chore: local edits');
  }
  return { fork, consumer, base, theirs: fork.git('rev-parse', 'HEAD').trim() };
}

// ---- reading the work area and the consumer ---------------------------------------------------------

const work = (repo: TempRepo): string => join(repo.git('rev-parse', '--absolute-git-dir').trim(), 'superspec-migrate');

const read = (repo: TempRepo, rel: string): string => readFileSync(join(repo.dir, rel), 'utf8');
const readWork = (repo: TempRepo, rel: string): string => readFileSync(join(work(repo), rel), 'utf8');

function writeWork(repo: TempRepo, rel: string, text: string): void {
  const file = join(work(repo), rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** The `plan` file as `<path> <kind>`, the order the brief lists. */
const planOf = (repo: TempRepo): string[] =>
  readWork(repo, 'plan')
    .trim()
    .split('\n')
    .map((line) => {
      const [kind, path] = line.split('\t');
      return `${path} ${kind}`;
    });

const reportPath = (repo: TempRepo): string =>
  `${REPORTS}/${readWork(repo, 'date').trim()}-${readWork(repo, 'theirs-commit').trim().slice(0, 7)}.md`;

/** Writes the report draft and runs the report block, as the instructions do. */
function writeReport(consumer: TempRepo, shell = 'bash'): string {
  writeWork(consumer, 'report.md', '# Superspec migration\n\nNo change rows.\n');
  ok(run(consumer, 'report', {}, shell), 'report');
  return reportPath(consumer);
}

/** Writes the paths the agent changed outside the schema folder, one per line. */
function setExtra(consumer: TempRepo, paths: string[]): void {
  writeWork(consumer, 'extra', paths.map((path) => `${path}\n`).join(''));
}

/** The agent's post-apply work: a new policy file and a line appended to AGENTS.md. */
async function addExtras(consumer: TempRepo): Promise<string[]> {
  await consumer.write('openspec/decision-policy.md', '# Decision policy\n');
  appendFileSync(join(consumer.dir, 'AGENTS.md'), '- Superspec: follow the schema.\n');
  const paths = ['openspec/decision-policy.md', 'AGENTS.md'];
  setExtra(consumer, paths);
  return paths;
}

/** prepare then plan, both expected to pass. */
function start(f: Fixture, shell = 'bash'): void {
  ok(run(f.consumer, 'prepare', { SUPERSPEC_SOURCE: f.fork.dir }, shell), 'prepare');
  ok(run(f.consumer, 'plan'), 'plan');
}

/** Undo, then every assertion the undo tests share. */
function undoRestores(f: Fixture, report?: string): void {
  ok(run(f.consumer, 'undo'), 'undo');
  assert.equal(f.consumer.git('status', '--porcelain'), 'A  staged\n', 'other staged work stays staged');
  assert.equal(read(f.consumer, 'AGENTS.md'), '# repository rules\n', 'AGENTS.md is restored');
  assert.equal(existsSync(join(f.consumer.dir, 'openspec/decision-policy.md')), false, 'the policy file is gone');
  assert.equal(existsSync(join(f.consumer.dir, DIR, STAMP)), false, 'the stamp is gone');
  if (report !== undefined) assert.equal(existsSync(join(f.consumer.dir, report)), false, 'the report is gone');
  assert.equal(existsSync(work(f.consumer)), false, 'the work area is deleted');
}

// ---- the tests --------------------------------------------------------------------------------------

interface StopCase {
  mutate: (f: Fixture) => Promise<void> | void;
  message: RegExp;
  env?: Record<string, string>;
}

/** Runs prepare after `mutate`, expecting a stop and no change in `git status --porcelain --ignored`. */
async function prepareStops({ mutate, message, env = {} }: StopCase): Promise<void> {
  const f = await fixture();
  await mutate(f);
  const before = f.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(f.consumer, 'prepare', { SUPERSPEC_SOURCE: f.fork.dir, ...env }), message);
  assert.equal(f.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
}

async function dirtyFolder({ consumer }: Fixture): Promise<void> {
  appendFileSync(join(consumer.dir, '.git', 'info', 'exclude'), '*.log\n');
  await consumer.write(`${DIR}/untracked.md`, 'u\n');
  await consumer.write(`${DIR}/ignored.log`, 'noise\n');
}

test('prepare stops without writing', async () => {
  await prepareStops({
    mutate: ({ consumer, fork, base }) => consumer.write(`${DIR}/${STAMP}`, stamp(fork.dir, base)),
    message: /has a stamp; follow references\/update\.md/,
  });
  await prepareStops({ mutate: dirtyFolder, message: /uncommitted, untracked or ignored/ });
  await prepareStops({
    mutate: ({ consumer }) => consumer.write('AGENTS.md', '# rewritten\n'),
    message: /AGENTS\.md has uncommitted changes/,
  });
  await prepareStops({
    mutate: ({ consumer }) => rmSync(join(consumer.dir, DIR), { recursive: true }),
    message: /is missing/,
  });
  await prepareStops({
    mutate: ({ fork }) => {
      fork.git('branch', '-m', 'main', 'trunk');
    },
    message: /has no main branch/,
  });
  await prepareStops({
    mutate: () => undefined,
    message: /openspec validate --all fails/,
    env: { STUB_VALIDATE_FAILS: '1' },
  });
});

test('plan classifies every path and writes nothing', async () => {
  const f = await fixture();
  start(f);
  assert.deepEqual(planOf(f.consumer), [
    'a.md replaced',
    'fork only unchanged',
    'gone.md removed',
    'local.md removed',
    'new.md added',
    'sub/new file.md added',
  ]);
  assert.equal(f.consumer.git('status', '--porcelain'), '', 'the repository is untouched');
  assert.match(readWork(f.consumer, 'dropped.diff'), /mine/, 'the dropped local edit is in the diff');
  assert.equal(readWork(f.consumer, 'exact-match').trim(), 'none', 'no fork commit matches the edited copy');

  const exact = await fixture({ local: false });
  start(exact);
  assert.equal(readWork(exact.consumer, 'exact-match').trim(), exact.base, 'the copy matches the fork base');
});

test('update points an unstamped copy to migrate', async () => {
  const f = await fixture();
  stops(runUpdate(f.consumer, 'prepare'), /references\/migrate\.md/);
});

test('apply makes the folder the fork plus a stamp', async () => {
  const f = await fixture();
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  assert.equal(read(f.consumer, `${DIR}/a.md`), 'a2\n');
  assert.equal(read(f.consumer, `${DIR}/fork only`), 'x\n');
  assert.equal(read(f.consumer, `${DIR}/new.md`), 'n\n');
  assert.equal(read(f.consumer, `${DIR}/sub/new file.md`), 's\n', 'the new subfolder file is written');
  assert.equal(existsSync(join(f.consumer.dir, DIR, 'gone.md')), false, 'the fork deletion is applied');
  assert.equal(existsSync(join(f.consumer.dir, DIR, 'local.md')), false, 'the local-only file is removed');
  const text = read(f.consumer, `${DIR}/${STAMP}`);
  assert.ok(text.includes(`\ncommit: ${f.theirs}\n`), 'commit is the fork head');
  assert.ok(text.includes(`\nsource: ${f.fork.dir}\n`), 'source is the run source');
  assert.ok(text.includes('\nref: main\n'), 'ref is main');
  assert.ok(text.includes(`\ninstalled: ${readWork(f.consumer, 'date').trim()}\n`), 'installed is the run date');
});

test('migrate:apply stops without a config', async () => {
  const f = await fixture();
  start(f);
  rmSync(join(f.consumer.dir, CONFIG));
  stops(run(f.consumer, 'apply'), /openspec\/config\.yaml is missing/);
  assert.equal(
    f.consumer.git('status', '--porcelain', '--untracked-files=all', '--', DIR),
    '',
    'the folder is unchanged',
  );
  assert.equal(existsSync(join(work(f.consumer), 'applied')), false, 'nothing counts as applied');
});

/** apply, then the lifecycle step's edit of the config, listed in `extra` and recorded. */
async function registerInConfig(): Promise<Fixture> {
  const f = await fixture();
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  appendFileSync(join(f.consumer.dir, CONFIG), 'lifecycle: {}\n');
  setExtra(f.consumer, [CONFIG]);
  ok(run(f.consumer, 'record'), 'record');
  return f;
}

test('the migration commit holds the config', async () => {
  const committed = await registerInConfig();
  writeReport(committed.consumer);
  ok(run(committed.consumer, 'commit'), 'commit');
  assert.match(committed.consumer.git('show', '--name-only', '--format=', 'HEAD'), /^openspec\/config\.yaml$/m);

  const undone = await registerInConfig();
  ok(run(undone.consumer, 'undo'), 'undo');
  assert.equal(read(undone.consumer, CONFIG), CONFIG_TEXT, 'undo restores the config');
});

test('apply and commit refuse a fork file the repository ignores', async () => {
  const early = await fixture({
    consumerFiles: { '.gitignore': '*.log\n' },
    forkFiles: { [`${DIR}/new.log`]: 'log\n' },
  });
  start(early);
  const before = early.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(early.consumer, 'apply'), /ignore rule/);
  assert.equal(early.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
  assert.equal(existsSync(join(early.consumer.dir, DIR, 'new.log')), false, 'nothing is written');

  const late = await fixture({ forkFiles: { [`${DIR}/new.log`]: 'log\n' } });
  start(late);
  ok(run(late.consumer, 'apply'), 'apply');
  await late.consumer.write('.gitignore', '*.log\n');
  setExtra(late.consumer, ['.gitignore']);
  ok(run(late.consumer, 'record'), 'record');
  writeReport(late.consumer);
  stops(run(late.consumer, 'commit'), /ignore rule/);
});

test('apply and commit refuse an ignored stamp', async () => {
  const early = await fixture({ consumerFiles: { '.gitignore': '*.yaml\n' } });
  start(early);
  const before = early.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored');
  stops(run(early.consumer, 'apply'), /ignore rule/);
  assert.equal(early.consumer.git('status', '--porcelain', '--untracked-files=all', '--ignored'), before);
  assert.equal(existsSync(join(early.consumer.dir, DIR, STAMP)), false, 'the stamp is not written');

  const late = await fixture();
  start(late);
  ok(run(late.consumer, 'apply'), 'apply');
  await late.consumer.write('.gitignore', '*.yaml\n');
  setExtra(late.consumer, ['.gitignore']);
  ok(run(late.consumer, 'record'), 'record');
  writeReport(late.consumer);
  stops(run(late.consumer, 'commit'), /ignore rule/);
});

test('migration is one commit', async () => {
  const f = await fixture();
  await f.consumer.write('staged', 'staged\n');
  f.consumer.git('add', 'staged');
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  await addExtras(f.consumer);
  ok(run(f.consumer, 'record'), 'record');
  const report = writeReport(f.consumer);
  ok(run(f.consumer, 'commit'), 'commit');

  const paths = f.consumer.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').filter(Boolean).sort();
  assert.deepEqual(
    paths,
    [
      'AGENTS.md',
      `${DIR}/${STAMP}`,
      `${DIR}/a.md`,
      `${DIR}/gone.md`,
      `${DIR}/local.md`,
      `${DIR}/new.md`,
      `${DIR}/sub/new file.md`,
      'openspec/decision-policy.md',
      report,
    ].sort(),
    'the commit holds the migration files only',
  );
  assert.equal(f.consumer.git('status', '--porcelain'), 'A  staged\n', 'staged work elsewhere stays staged');
  assert.equal(
    f.consumer.git('log', '-1', '--format=%s').trim(),
    `chore: migrate the Superspec schema to ${f.theirs.slice(0, 7)}`,
  );

  f.consumer.git('restore', '--staged', 'staged');
  f.consumer.git('revert', '--no-edit', 'HEAD');
  assert.equal(
    f.consumer.git('diff', '--stat', 'HEAD~2', '--', 'openspec', 'AGENTS.md'),
    '',
    'the revert restores the copy',
  );
});

test('a file changed after record blocks commit and undo', async () => {
  const f = await fixture();
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  await addExtras(f.consumer);
  ok(run(f.consumer, 'record'), 'record');
  writeReport(f.consumer);
  await f.consumer.write('AGENTS.md', '# edited after record\n');
  stops(run(f.consumer, 'commit'), /changed after it was recorded/);
  stops(run(f.consumer, 'undo'), /changed after it was recorded/);
  assert.equal(read(f.consumer, 'AGENTS.md'), '# edited after record\n', 'the late edit is kept');
  ok(run(f.consumer, 'record'), 'the second record');
  ok(run(f.consumer, 'commit'), 'commit');
  assert.equal(f.consumer.git('show', 'HEAD:AGENTS.md'), '# edited after record\n', 'record accepted the edit');
});

/** Commits `rel` at `base` and leaves `edit` in the worktree. */
async function dirtyDocs(consumer: TempRepo, rel: string, edit: string): Promise<void> {
  await consumer.write(rel, 'base\n');
  commitAll(consumer, `chore: add ${rel}`);
  await consumer.write(rel, edit);
}

test('record refuses a path dirty at prepare', async () => {
  const dirty = await fixture();
  await dirtyDocs(dirty.consumer, 'docs/x.md', 'edit\n');
  start(dirty);
  ok(run(dirty.consumer, 'apply'), 'apply');
  setExtra(dirty.consumer, ['docs/x.md']);
  stops(run(dirty.consumer, 'record'), /dirty before the migration/);
  assert.equal(read(dirty.consumer, 'docs/x.md'), 'edit\n', 'the earlier edit survives');

  const dotted = await fixture();
  await dirtyDocs(dotted.consumer, 'README.md', 'edit\n');
  start(dotted);
  ok(run(dotted.consumer, 'apply'), 'apply');
  setExtra(dotted.consumer, ['./README.md']);
  stops(run(dotted.consumer, 'record'), /not a canonical path/);
  stops(run(dotted.consumer, 'undo'), /run the record block first/);
  assert.equal(read(dotted.consumer, 'README.md'), 'edit\n', 'the earlier edit survives a dotted spelling');

  const doubled = await fixture();
  await dirtyDocs(doubled.consumer, 'docs/x.md', 'edit\n');
  start(doubled);
  ok(run(doubled.consumer, 'apply'), 'apply');
  setExtra(doubled.consumer, ['docs//x.md']);
  stops(run(doubled.consumer, 'record'), /not a canonical path/);
  assert.equal(read(doubled.consumer, 'docs/x.md'), 'edit\n', 'the earlier edit survives a doubled separator');

  const variant = await fixture();
  await dirtyDocs(variant.consumer, 'README.md', 'edit\n');
  start(variant);
  ok(run(variant.consumer, 'apply'), 'apply');
  setExtra(variant.consumer, ['README.MD']);
  stops(run(variant.consumer, 'record'), /dirty before the migration/);
  stops(run(variant.consumer, 'undo'), /run the record block first/);
  assert.equal(read(variant.consumer, 'README.md'), 'edit\n', 'the earlier edit survives a case variant');

  const unlisted = await fixture();
  start(unlisted);
  ok(run(unlisted.consumer, 'apply'), 'apply');
  await unlisted.consumer.write('docs/y.md', 'new\n');
  stops(run(unlisted.consumer, 'record'), /not listed in extra/);

  const changed = await fixture();
  await dirtyDocs(changed.consumer, 'docs/x.md', 'edit one\n');
  start(changed);
  ok(run(changed.consumer, 'apply'), 'apply');
  await changed.consumer.write('docs/x.md', 'edit two\n');
  stops(run(changed.consumer, 'record'), /changed since prepare/);

  const ignored = await fixture();
  start(ignored);
  ok(run(ignored.consumer, 'apply'), 'apply');
  appendFileSync(join(ignored.consumer.dir, '.git', 'info', 'exclude'), 'docs/ignored.md\n');
  await ignored.consumer.write('docs/ignored.md', 'ignored\n');
  setExtra(ignored.consumer, ['docs/ignored.md']);
  stops(run(ignored.consumer, 'record'), /is ignored/);

  const directory = await fixture();
  start(directory);
  ok(run(directory.consumer, 'apply'), 'apply');
  await directory.consumer.write('docs/folder/inner.md', 'inner\n');
  setExtra(directory.consumer, ['docs/folder']);
  stops(run(directory.consumer, 'record'), /is a directory/);
});

test('record refuses unsafe paths', async () => {
  const f = await fixture();
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  for (const path of ['.git/config', '../x', '/tmp/x']) {
    setExtra(f.consumer, [path]);
    stops(run(f.consumer, 'record'), /not a safe path/);
  }
  mkdirSync(join(f.consumer.dir, 'elsewhere'));
  symlinkSync('elsewhere', join(f.consumer.dir, 'linked'));
  setExtra(f.consumer, ['linked/x.md']);
  stops(run(f.consumer, 'record'), /not a safe path/);
});

test('record refuses an absent extra path but accepts a tracked deletion', async () => {
  const absent = await fixture();
  start(absent);
  ok(run(absent.consumer, 'apply'), 'apply');
  setExtra(absent.consumer, ['docs/absent.md']);
  stops(run(absent.consumer, 'record'), /absent and not tracked at HEAD/);

  const deleted = await fixture();
  start(deleted);
  ok(run(deleted.consumer, 'apply'), 'apply');
  rmSync(join(deleted.consumer.dir, 'AGENTS.md'));
  setExtra(deleted.consumer, ['AGENTS.md']);
  ok(run(deleted.consumer, 'record'), 'a tracked deletion is a legitimate extra path');
});

test('record refuses a symlinked extra path', async () => {
  const f = await fixture();
  const outside = scratch('superspec-outside-');
  const target = join(outside, 'target.md');
  writeFileSync(target, 'outside\n');
  symlinkSync(target, join(f.consumer.dir, 'link.md'));
  commitAll(f.consumer, 'chore: add a linked file');
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  writeFileSync(join(f.consumer.dir, 'link.md'), 'changed\n');
  setExtra(f.consumer, ['link.md']);
  stops(run(f.consumer, 'record'), /is a symlink/);
  assert.equal(readFileSync(target, 'utf8'), 'changed\n', 'record refuses before undo can miss the outside file');
});

test('commit refuses an ignored placement file inside the folder', async () => {
  const f = await fixture({ consumerFiles: { '.gitignore': '*.log\n' } });
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  await f.consumer.write(`${DIR}/placed.log`, 'placed\n');
  ok(run(f.consumer, 'record'), 'record');
  writeReport(f.consumer);
  stops(run(f.consumer, 'commit'), /ignore rule/);
});

test('the blocks run under sh', async () => {
  const f = await fixture();
  await f.consumer.write('staged', 'staged\n');
  f.consumer.git('add', 'staged');
  ok(run(f.consumer, 'prepare', { SUPERSPEC_SOURCE: f.fork.dir }, 'sh'), 'prepare');
  ok(run(f.consumer, 'plan', {}, 'sh'), 'plan');
  ok(run(f.consumer, 'apply', {}, 'sh'), 'apply');
  await addExtras(f.consumer);
  ok(run(f.consumer, 'record', {}, 'sh'), 'record');
  const report = writeReport(f.consumer, 'sh');
  ok(run(f.consumer, 'commit', {}, 'sh'), 'commit');
  assert.equal(f.consumer.git('status', '--porcelain'), 'A  staged\n', 'staged work elsewhere stays staged');
  assert.ok(f.consumer.git('show', '--name-only', '--format=', 'HEAD').includes(report), 'the commit holds the report');
});

test('undo restores before the report', async () => {
  const f = await fixture();
  await f.consumer.write('staged', 'staged\n');
  f.consumer.git('add', 'staged');
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  await addExtras(f.consumer);
  ok(run(f.consumer, 'record'), 'record');
  undoRestores(f);
});

test('undo restores', async () => {
  const f = await fixture();
  await f.consumer.write('staged', 'staged\n');
  f.consumer.git('add', 'staged');
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  await addExtras(f.consumer);
  ok(run(f.consumer, 'record'), 'record');
  const report = writeReport(f.consumer);
  undoRestores(f, report);
});

// ---- superspec-guards installed by the migration ----------------------------------------------------

const LOCK = '.agents/harness/lock.json';
const GUARDS = '.agents/harness/superspec-guards/cli.mjs';

test('prepare stops on an uncommitted harness lock', async () => {
  const f = await fixture({ consumerFiles: { [LOCK]: '{}\n' } });
  await f.consumer.write(LOCK, '{"tools": {}}\n');
  stops(run(f.consumer, 'prepare', { SUPERSPEC_SOURCE: f.fork.dir }), /\.agents\/harness has uncommitted changes/);
});

/** A migration whose reminder step installed superspec-guards, recorded and ready to commit or undo. */
async function withGuards(): Promise<Fixture> {
  const f = await fixture({ consumerFiles: { [LOCK]: '{}\n' } });
  await f.consumer.write('staged', 'staged\n');
  f.consumer.git('add', 'staged');
  start(f);
  ok(run(f.consumer, 'apply'), 'apply');
  const paths = await addExtras(f.consumer);
  await f.consumer.write(LOCK, '{"tools": {}}\n');
  await f.consumer.write(GUARDS, 'export {};\n');
  setExtra(f.consumer, [...paths, LOCK, GUARDS]);
  ok(run(f.consumer, 'record'), 'record');
  return f;
}

test('the migration commit holds what the superspec-guards install wrote', async () => {
  const f = await withGuards();
  writeReport(f.consumer);
  ok(run(f.consumer, 'commit'), 'commit');
  const paths = f.consumer.git('show', '--name-only', '--format=', 'HEAD').split('\n');
  assert.ok(paths.includes(LOCK) && paths.includes(GUARDS), paths.join(' '));
});

test('undo removes the superspec-guards the migration installed', async () => {
  const f = await withGuards();
  undoRestores(f);
  assert.equal(read(f.consumer, LOCK), '{}\n');
  assert.equal(existsSync(join(f.consumer.dir, '.agents/harness/superspec-guards')), false);
});

test('migrate takes the reminder as onboard does and counts both CLIs for an own runtime', () => {
  const text = readFileSync(MIGRATE, 'utf8');
  const step = text
    .slice(text.indexOf('4. Install the reminder'), text.indexOf('5. Move, rewrite or delete'))
    .replace(/\s+/g, ' ');
  for (const phrase of [
    'superspec-guards',
    'no `.agents/harness/rule-engine/cli.mjs`',
    'no `.agents/harness/hooked-rules/cli.mjs`',
    '`$work/extra`',
  ]) {
    assert.ok(step.includes(phrase), `step 4 says ${phrase}`);
  }
});
