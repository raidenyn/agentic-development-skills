import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { boardState, fakeGitHub } from '../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../tests/support/conductor/fakes.mts';
import { tempDir } from '../../tests/support/temp.mts';
import { main } from './cli.mts';
import type { InstallSource } from './lib/conductor.types.mts';

async function setup(t: TestContext) {
  const tmp = await tempDir({
    files: { 'm/conductor.mjs': 'c\n', 'm/cli.mjs': 'cli\n', 'm/lib/a.mjs': 'a\n', 't/start.md': 's\n' },
  });
  const source: InstallSource = { modulesDir: join(tmp.dir, 'm'), templatesDir: join(tmp.dir, 't') };
  const target = join(tmp.dir, 'out');
  await nodeFs.mkdir(target);
  const t3 = fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
    [/^workflow start /, { stdout: ' started run-1\n' }],
  ]);
  const outs: string[] = [];
  const errs: string[] = [];
  const state = boardState();
  state.repo.nameWithOwner = 'o/r';
  state.item.issue.number = 7;
  state.item.fields.status = { name: 'Ready', updatedAt: '2026-12-13T04:00:00Z' };
  // The files the secret command reads and writes, the standard input it may read, and the failures to raise.
  const files = new Map<string, { data: string; mode: number }>();
  const wrote: { path: string; data: string; mode: number; exclusive: boolean }[] = [];
  const renamed: { from: string; to: string }[] = [];
  const removed: string[] = [];
  const stdin = { text: '' };
  const faults = { stat: null as NodeJS.ErrnoException | null, rename: null as NodeJS.ErrnoException | null };
  const deps = {
    gh: fakeGitHub(state),
    t3,
    env: {},
    home: '/nowhere',
    source,
    out: (s: string) => outs.push(s),
    err: (s: string) => errs.push(s),
    writeFile: async (path: string, data: string, opts: { mode: number; exclusive?: boolean }) => {
      // A file that appeared between the check and the write is refused, as an exclusive create does.
      if (opts.exclusive === true && files.has(path)) throw fault('EEXIST', path);
      wrote.push({ path, data, mode: opts.mode, exclusive: opts.exclusive === true });
      files.set(path, { data, mode: opts.mode });
    },
    rename: async (from: string, to: string) => {
      if (faults.rename !== null) throw faults.rename;
      renamed.push({ from, to });
      const file = files.get(from);
      if (file === undefined) throw fault('ENOENT', from);
      files.delete(from);
      files.set(to, file);
    },
    remove: async (path: string) => {
      removed.push(path);
      files.delete(path);
    },
    stat: async (path: string) => {
      if (faults.stat !== null) throw faults.stat;
      const file = files.get(path);
      if (file === undefined) throw fault('ENOENT', path);
      return { isFile: true, uid: 1000, mode: file.mode };
    },
    now: () => new Date('2026-12-13T07:00:00Z'),
    random: () => Buffer.from(TEMP_SUFFIX, 'hex'),
    stdin: async () => stdin.text,
  };
  t.after(tmp.cleanup);
  return { t3, target, outs, errs, deps, files, wrote, renamed, removed, stdin, faults };
}

const SECRET_PATH = '/nowhere/.t3/userdata/secrets/project-conductor-webhook';
/** The hex this file's fake `random` gives: the secret it generates and the suffix of its replacement's temp file. */
const TEMP_SUFFIX = 'ab'.repeat(32);
const TEMP_PATH = `${SECRET_PATH}.${TEMP_SUFFIX}.tmp`;

/** A file-system failure the fakes raise, with the `code` the command reads. */
function fault(code: string, path: string = SECRET_PATH): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${path}`), { code, path });
}

test('install copies the source and prints the count, then check passes', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['install', '--dir', s.target], s.deps), 0);
  assert.match(s.outs.join('\n'), /installed \d+ files/);
  assert.doesNotMatch(s.outs.join('\n'), /restart the T3 server/);
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8'), 'a\n');
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/templates/start.md'), 'utf8'), 's\n');
  s.outs.length = 0;
  assert.equal(await main(['check', '--dir', s.target], s.deps), 0);
  assert.doesNotMatch(s.outs.join('\n'), /missing/);
});

test('a second install prints the restart hint', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  s.outs.length = 0;
  await main(['install', '--dir', s.target], s.deps);
  assert.ok(s.outs.includes('If a run does not use the new code, restart the T3 server.'));
});

test('check on an empty folder returns 1 and prints each missing file', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['check', '--dir', s.target], s.deps), 1);
  const text = s.outs.join('\n');
  assert.match(text, /missing project-conductor\/conductor\.mjs/);
  assert.match(text, /missing project-conductor\/templates\/start\.md/);
});

test('remove takes the install away', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  assert.equal(await main(['remove', '--dir', s.target], s.deps), 0);
  assert.deepEqual(await nodeFs.readdir(s.target), []);
});

test('install refused by a run returns 1 and names it on stderr', async (t) => {
  const s = await setup(t);
  s.deps.t3 = fakeCaller([
    [
      /^workflow list --status waiting/,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-task', runId: 'r7' }]) },
    ],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target], s.deps), 1);
  assert.match(s.errs.join('\n'), /r7/);
});

test('start calls t3 workflow start and passes its text through unchanged', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['start', '--board', board, '--issue', 'O/R#7', '--project', '/p'], s.deps), 0);
  const call = s.t3.calls.find((c) => c.startsWith('workflow start'));
  const input = { board, repo: 'o/r', issue: 7, attempt: 1, ready: '2026-12-13T04:00:00Z', project: '/p' };
  assert.equal(
    call,
    `workflow start project-conductor-task --input ${JSON.stringify(input)} --key o/r#7 attempt 1 ready 2026-12-13T04:00:00Z`,
  );
  assert.deepEqual(s.outs, ['started run-1']);
});

test('start refuses a task that is not Ready', async (t) => {
  const s = await setup(t);
  const state = boardState();
  state.repo.nameWithOwner = 'o/r';
  state.item.issue.number = 7;
  s.deps.gh = fakeGitHub(state);
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['start', '--board', board, '--issue', 'O/R#7', '--project', '/p'], s.deps), 1);
  assert.match(s.errs.join('\n'), /not Ready: Status is Backlog/);
  assert.equal(
    s.t3.calls.some((c) => c.startsWith('workflow start')),
    false,
  );
});

test('restart starts a tick for the board under a fresh hand key', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  // Each command passes a value of its own, so two commands are never one run.
  let n = 0;
  s.deps.random = () => Buffer.from(`${(++n).toString(16).padStart(2, '0')}`.repeat(32), 'hex');
  assert.equal(await main(['restart', '--board', board, 'O/R#7', 'attempt', '2'], s.deps), 0);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const starts = s.t3.calls.filter((call) => call.startsWith('workflow start project-conductor-tick'));
  assert.equal(starts.length, 2, s.t3.calls.join('\n'));
  const payload = { manual: true, board, restart: { repo: 'O/R', issue: 7, attempt: 2 } };
  const prefix = `workflow start project-conductor-tick --input ${JSON.stringify(payload)} --key hand/${board}/2026-12-13T07:00:00.000Z/`;
  assert.ok(starts[0]!.startsWith(prefix), starts[0]);
  assert.notEqual(starts[0], starts[1]);
  assert.deepEqual(s.outs, ['started run-1', 'started run-1']);
});

test('restart refuses an issue that is not written owner/name#n and an attempt below 2', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['restart', '--board', board, 'o/r', 'attempt', '2'], s.deps), 1);
  assert.match(s.errs.join('\n'), /owner\/name#n/);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '1'], s.deps), 1);
  assert.match(s.errs.join('\n'), /2 or more/);
  assert.equal(await main(['restart', 'o/r#7', 'attempt', '2'], s.deps), 2);
  assert.equal(
    s.t3.calls.some((call) => call.startsWith('workflow start project-conductor-tick')),
    false,
  );
});

test('secret writes 32 random bytes as hex with mode 0600 and prints none of it', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['secret'], s.deps), 0);
  // One exclusive create, so a file that appears after the check is never written over.
  assert.deepEqual(s.wrote, [{ path: SECRET_PATH, data: TEMP_SUFFIX, mode: 0o600, exclusive: true }]);
  assert.deepEqual(s.renamed, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: TEMP_SUFFIX, mode: 0o600 });
  assert.deepEqual(s.errs, []);
  assert.doesNotMatch(s.outs.join('\n'), new RegExp(TEMP_SUFFIX));
});

test('secret refuses an existing file and names --replace, leaving the file unchanged', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /--replace/);
  assert.deepEqual(s.wrote, []);
  assert.deepEqual(s.renamed, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
});

test('secret --replace puts a fresh 0600 file over the old one, never writing into it', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  assert.equal(await main(['secret', '--replace'], s.deps), 0);
  // The secret is created in a new 0600 file and renamed over the permissive one, so it is never open to others.
  assert.deepEqual(s.wrote, [{ path: TEMP_PATH, data: TEMP_SUFFIX, mode: 0o600, exclusive: true }]);
  assert.deepEqual(s.renamed, [{ from: TEMP_PATH, to: SECRET_PATH }]);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: TEMP_SUFFIX, mode: 0o600 });
  assert.equal(s.files.has(TEMP_PATH), false);
});

test('a replacement that fails keeps the old secret and leaves no temporary file', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  s.faults.rename = fault('EACCES');
  assert.equal(await main(['secret', '--replace'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be replaced/);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
  assert.deepEqual(s.removed, [TEMP_PATH]);
  assert.equal(s.files.has(TEMP_PATH), false);
});

test('a temporary create that fails leaves the file already at that path alone', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  // A file this command did not create already holds the temporary path: the exclusive create fails, and nothing of
  // this invocation may remove it.
  const foreign = { data: 'a file this command did not create', mode: 0o600 };
  s.files.set(TEMP_PATH, foreign);
  assert.equal(await main(['secret', '--replace'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be replaced/);
  assert.deepEqual(s.removed, []);
  assert.deepEqual(s.files.get(TEMP_PATH), foreign);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
});

test('a file that appears after the check is never overwritten without --replace', async (t) => {
  const s = await setup(t);
  // The check sees no file, and the exclusive create then finds one.
  s.files.set(SECRET_PATH, { data: 'appeared meanwhile', mode: 0o644 });
  s.faults.stat = fault('ENOENT');
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /--replace/);
  assert.deepEqual(s.wrote, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'appeared meanwhile', mode: 0o644 });
});

test('a check that fails for another reason is reported, never read as absence', async (t) => {
  const s = await setup(t);
  s.faults.stat = fault('EACCES');
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be checked/);
  assert.deepEqual(s.wrote, []);
});

test('secret --stdin stores the owner value with mode 0600 and prints none of it', async (t) => {
  const s = await setup(t);
  const value = 'k'.repeat(40);
  s.stdin.text = `${value}\n`;
  assert.equal(await main(['secret', '--stdin'], s.deps), 0);
  assert.deepEqual(s.wrote, [{ path: SECRET_PATH, data: value, mode: 0o600, exclusive: true }]);
  assert.doesNotMatch(`${s.outs.join('\n')}\n${s.errs.join('\n')}`, new RegExp(value));
});

test('secret --stdin refuses a value shorter than 32 characters', async (t) => {
  const s = await setup(t);
  s.stdin.text = 'too short\n';
  assert.equal(await main(['secret', '--stdin'], s.deps), 1);
  assert.match(s.errs.join('\n'), /32 characters/);
  assert.deepEqual(s.wrote, []);
});

test('secret writes under the T3 home the environment names', async (t) => {
  const s = await setup(t);
  s.deps.env = { T3CODE_HOME: '/other' };
  assert.equal(await main(['secret'], s.deps), 0);
  assert.equal(s.wrote[0]?.path, '/other/userdata/secrets/project-conductor-webhook');
});

test('an unknown command returns 2 with a usage line', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['bogus'], s.deps), 2);
  assert.match(s.errs.join('\n'), /usage:/);
  assert.equal(await main(['start', '--board', 'x'], s.deps), 2);
  assert.equal(await main(['install', '--nope'], s.deps), 2);
  s.deps.env = { T3CODE_WORKFLOWS: '/w/one.mjs' };
  assert.equal(await main(['bogus'], s.deps), 2);
});

test('importing cli.mts runs nothing: no output and no call on the fakes', async (t) => {
  const s = await setup(t);
  const mod = await import('./cli.mts');
  assert.equal(typeof mod.main, 'function');
  assert.deepEqual([s.outs, s.errs, s.t3.calls], [[], [], []]);
});
