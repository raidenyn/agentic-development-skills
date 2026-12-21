import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { tempDir } from '../../../../../tests/support/temp.mts';
import type { InstallFs, InstallSource } from './conductor.types.mts';
import { check, ENTRY, install, keeperEntry, recordKeeper, refusal, remove, workflowsDir } from './install.mts';

const idle = () =>
  fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);

async function source(files: Record<string, string> = {}): Promise<{ src: InstallSource; cleanup(): Promise<void> }> {
  const t = await tempDir({
    files: {
      'm/conductor.mjs': 'export const definition = {};\n',
      'm/cli.mjs': 'cli\n',
      'm/lib/a.mjs': 'a\n',
      't/start.md': 'start\n',
      ...files,
    },
  });
  return { src: { modulesDir: join(t.dir, 'm'), templatesDir: join(t.dir, 't') }, cleanup: t.cleanup };
}

function recordingFs(): InstallFs & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    async writeFile(path, data) {
      log.push(`write ${path}`);
      await nodeFs.writeFile(path, data);
    },
    async rename(from, to) {
      log.push(`rename ${from} ${to}`);
      await nodeFs.rename(from, to);
    },
    async mkdir(path, opts) {
      return nodeFs.mkdir(path, opts);
    },
    async rm(path, opts) {
      log.push(`rm ${path}`);
      await nodeFs.rm(path, opts);
    },
  };
}

const exists = (p: string) =>
  nodeFs.access(p).then(
    () => true,
    () => false,
  );

test('ENTRY registers every workflow of the one definition file', () => {
  assert.equal(
    ENTRY,
    [
      '// Installed by project-conductor. Do not edit.',
      "import { definitions } from './project-conductor/conductor.mjs';",
      'export default definitions.map((definition) => T3.workflow(definition.name, definition.options(), definition.body()));',
      '',
    ].join('\n'),
  );
});

test('install writes the entry, modules without cli.mjs, templates and the record', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  const result = await install(dir.dir, s.src, idle());
  assert.equal(await nodeFs.readFile(join(dir.dir, 'project-conductor.mjs'), 'utf8'), ENTRY);
  const base = join(dir.dir, 'project-conductor');
  assert.equal(await exists(join(base, 'conductor.mjs')), true);
  assert.equal(await exists(join(base, 'lib/a.mjs')), true);
  assert.equal(await exists(join(base, 'cli.mjs')), false);
  assert.equal(await nodeFs.readFile(join(base, 'templates/start.md'), 'utf8'), 'start\n');
  const record = JSON.parse(await nodeFs.readFile(join(base, 'install.json'), 'utf8'));
  assert.equal(record.files['lib/a.mjs'], createHash('sha256').update('a\n').digest('hex'));
  assert.deepEqual(Object.keys(record.files).sort(), ['conductor.mjs', 'lib/a.mjs', 'templates/start.md']);
  assert.ok(result.written.length >= 4);
  assert.match(ENTRY, /definition\.options\(\)[\s\S]*definition\.body\(\)/);
});

test('the entry is the last file written, through the dot-file renamed into place', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  const fs = recordingFs();
  await install(dir.dir, s.src, idle(), fs);
  const writes = fs.log.filter((l) => l.startsWith('write '));
  assert.equal(writes.at(-1), `write ${join(dir.dir, '.project-conductor.mjs.tmp')}`);
  assert.equal(writes.length, 5);
  assert.equal(
    fs.log.at(-1),
    `rename ${join(dir.dir, '.project-conductor.mjs.tmp')} ${join(dir.dir, 'project-conductor.mjs')}`,
  );
});

test('a re-install first removes the old entry and still writes the entry last', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  const fs = recordingFs();
  await install(dir.dir, s.src, idle(), fs);
  assert.equal(fs.log[0], `rm ${join(dir.dir, 'project-conductor.mjs')}`);
  assert.match(fs.log.at(-1) as string, /^rename /);
  assert.equal(await nodeFs.readFile(join(dir.dir, 'project-conductor.mjs'), 'utf8'), ENTRY);
});

test('a second install removes a file the new source dropped', async (t) => {
  const dir = await tempDir();
  const s = await source({ 'm/lib/old.mjs': 'old\n' });
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  assert.equal(await exists(join(dir.dir, 'project-conductor/lib/old.mjs')), true);
  await nodeFs.rm(join(s.src.modulesDir, 'lib/old.mjs'));
  const result = await install(dir.dir, s.src, idle());
  assert.equal(await exists(join(dir.dir, 'project-conductor/lib/old.mjs')), false);
  assert.deepEqual(result.removed, ['lib/old.mjs']);
});

test('check reports a missing, a differing and an extra file', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  const base = join(dir.dir, 'project-conductor');
  await nodeFs.rm(join(base, 'lib/a.mjs'));
  await nodeFs.writeFile(join(base, 'templates/start.md'), 'edited\n');
  await nodeFs.writeFile(join(base, 'stray.mjs'), 'x');
  assert.deepEqual(await check(dir.dir, s.src), {
    missing: ['project-conductor/lib/a.mjs'],
    differing: ['project-conductor/templates/start.md'],
    extra: ['project-conductor/stray.mjs'],
  });
});

test('check on a clean install finds nothing', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  assert.deepEqual(await check(dir.dir, s.src), { missing: [], differing: [], extra: [] });
});

test('install and remove refuse while a run is unfinished, and write nothing', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  const t3 = fakeCaller([
    [
      /^workflow list --status running/,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-task', runId: 'run9' }]) },
    ],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  await assert.rejects(install(dir.dir, s.src, t3), /run9/);
  await assert.rejects(remove(dir.dir, t3), /run9/);
  assert.deepEqual((await nodeFs.readdir(dir.dir)).sort(), ['project-conductor', 'project-conductor.mjs']);
});

test('install refuses while a claim entry is in the store, naming it', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  const t3 = fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: JSON.stringify([{ key: 'project-conductor/claim/r1' }]) }],
  ]);
  assert.match((await refusal(t3)) as string, /project-conductor\/claim\/r1/);
  await assert.rejects(install(dir.dir, s.src, t3), /project-conductor\/claim\/r1/);
  await assert.rejects(remove(dir.dir, t3), /project-conductor\/claim\/r1/);
  assert.deepEqual((await nodeFs.readdir(dir.dir)).sort(), ['project-conductor', 'project-conductor.mjs']);
  assert.equal(await refusal(idle()), null);
});

test('a missing source throws and leaves the earlier install whole', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  const gone = { ...s.src, modulesDir: join(dir.dir, 'no-such-folder') };
  await assert.rejects(install(dir.dir, gone, idle()), /ENOENT/);
  assert.deepEqual(await check(dir.dir, s.src), { missing: [], differing: [], extra: [] });
  const noEntry = await tempDir({ files: { 'm/lib/a.mjs': 'a\n' } });
  t.after(noEntry.cleanup);
  const bare = { modulesDir: join(noEntry.dir, 'm'), templatesDir: s.src.templatesDir };
  await assert.rejects(install(dir.dir, bare, idle()), /no conductor\.mjs/);
  assert.deepEqual(await check(dir.dir, s.src), { missing: [], differing: [], extra: [] });
});

test('remove takes away the entry, the folder and the record', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, idle());
  await remove(dir.dir, idle());
  assert.deepEqual(await nodeFs.readdir(dir.dir), []);
});

test('install --project records the verified keeper folder in the store', async () => {
  const t3 = fakeCaller([
    [/^thread list --project \/keeper --json$/, { stdout: '[]' }],
    [/^workflow store set project-conductor\/keeper /, { stdout: '' }],
    [/^workflow store list project-conductor\/keeper --json$/, { stdout: JSON.stringify([]) }],
  ]);
  assert.equal(await recordKeeper(t3, '/keeper'), 'written');
  assert.deepEqual(
    t3.calls.filter((call) => call.startsWith('workflow store set')),
    ['workflow store set project-conductor/keeper {"folder":"/keeper"}'],
  );
  // A plain install keeps the recorded entry: reading it does not write.
  assert.equal(await keeperEntry(t3), null);
});

test('install --project refuses a folder t3 does not list as a project', async () => {
  const t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 'No T3 Code project matches this folder' }]]);
  const kept = await recordKeeper(t3, '/not-a-project');
  assert.match((kept as { refused: string }).refused, /is not a T3 project/);
  assert.deepEqual(
    t3.calls.filter((call) => call.startsWith('workflow store set')),
    [],
  );
});

test('keeperEntry reads the recorded folder', async () => {
  const t3 = fakeCaller([
    [
      /^workflow store list project-conductor\/keeper --json$/,
      { stdout: JSON.stringify([{ key: 'project-conductor/keeper', value: { folder: '/keeper' } }]) },
    ],
  ]);
  assert.equal(await keeperEntry(t3), '/keeper');
});

test('workflowsDir picks the variable, then the T3 home, then the default', () => {
  assert.equal(workflowsDir({ T3CODE_WORKFLOWS: '/w' }, '/h'), '/w');
  assert.equal(workflowsDir({ T3CODE_HOME: '/t' }, '/h'), '/t/workflows');
  assert.equal(workflowsDir({}, '/h'), '/h/.t3/workflows');
  assert.throws(() => workflowsDir({ T3CODE_WORKFLOWS: '/w/one.mjs' }, '/h'), /T3CODE_WORKFLOWS/);
});

/** A store holding `keys`; the workflow list answers no unfinished run. */
function stored(keys: string[]): ReturnType<typeof fakeCaller> {
  return fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [
      /^workflow store list (\S+) --json$/,
      (args) => ({ stdout: JSON.stringify(keys.filter((key) => key.startsWith(args[3]!)).map((key) => ({ key }))) }),
    ],
    [/^workflow store delete /, { stdout: '' }],
  ]);
}

test('remove deletes this server caches and keeps the run and restart records', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, stored([]));
  const keys = [
    'project-conductor/keeper',
    'project-conductor/notice/run-1',
    'project-conductor/pass/https://github.com/users/o/projects/1',
    'project-conductor/project/o/r',
    'project-conductor/webhook/repo/o/r',
    'project-conductor/webhook/origin',
    'project-conductor/triggers/o/r',
    'project-conductor/smoke/run-9',
    'project-conductor/run/run-1',
    'project-conductor/restart/11',
  ];
  const t3 = stored(keys);
  const result = await remove(dir.dir, t3);
  assert.deepEqual(result.entries.sort(), [
    'project-conductor/keeper',
    'project-conductor/notice/run-1',
    'project-conductor/pass/https://github.com/users/o/projects/1',
    'project-conductor/project/o/r',
    'project-conductor/smoke/run-9',
    'project-conductor/triggers/o/r',
    'project-conductor/webhook/origin',
    'project-conductor/webhook/repo/o/r',
  ]);
  const deleted = t3.calls.filter((call) => call.startsWith('workflow store delete')).sort();
  assert.deepEqual(deleted, result.entries.map((key) => `workflow store delete ${key}`).sort());
  assert.equal(
    t3.calls.some((call) => call.startsWith('workflow store delete project-conductor/run/')),
    false,
  );
  assert.equal(
    t3.calls.some((call) => call.startsWith('workflow store delete project-conductor/restart/')),
    false,
  );
  assert.deepEqual(await nodeFs.readdir(dir.dir), []);
});

test('install and remove refuse while a cancel entry is in the store, naming it', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, stored([]));
  const t3 = stored(['project-conductor/cancel/run-7']);
  assert.match((await refusal(t3)) as string, /project-conductor\/cancel\/run-7/);
  await assert.rejects(install(dir.dir, s.src, t3), /project-conductor\/cancel\/run-7/);
  await assert.rejects(remove(dir.dir, t3), /project-conductor\/cancel\/run-7/);
  assert.deepEqual((await nodeFs.readdir(dir.dir)).sort(), ['project-conductor', 'project-conductor.mjs']);
});

test('install refuses while a tick run is unfinished', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, stored([]));
  const t3 = fakeCaller([
    [
      /^workflow list --status running /,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-tick', runId: 't1' }]) },
    ],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  await assert.rejects(install(dir.dir, s.src, t3), /t1/);
});

test('install refuses while a smoke run is unfinished', async (t) => {
  const dir = await tempDir();
  const s = await source();
  t.after(() => Promise.all([dir.cleanup(), s.cleanup()]));
  await install(dir.dir, s.src, stored([]));
  const t3 = fakeCaller([
    [
      /^workflow list --status waiting /,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-smoke', runId: 's1' }]) },
    ],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  await assert.rejects(install(dir.dir, s.src, t3), /s1/);
});
