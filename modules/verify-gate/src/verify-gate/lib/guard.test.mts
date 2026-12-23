// The guard against rewritten tests: what it records when a run fails and what it flags later. Real
// files in a temp folder, and a git that answers from a table.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type TestContext, test } from 'node:test';
import {
  acceptFlagged,
  closeBaseline,
  contentOf,
  flaggedText,
  itemList,
  judge,
  loadGuard,
  recordFailure,
  scopeOf,
} from './guard.mts';
import type { Content, Where } from './guard.types.mts';
import type { Level } from './tier.types.mts';

const V = { command: ['node', 'v.mjs'] };
const AT: Where = { branch: 'refs/heads/work', head: 'h1', base: 'b1', ref: 'origin/main' };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

type Answers = Record<string, string | number>;

// A string answers with exit 0 and that output, a number with that exit code; anything else is 128.
function fakeGit(answers: Answers) {
  const calls: string[] = [];
  const run = async (args: string[]) => {
    const key = args.join(' ');
    calls.push(key);
    const a = answers[key] ?? 128;
    return {
      args,
      code: typeof a === 'string' ? 0 : a,
      stdout: typeof a === 'string' ? a : '',
      stderr: '',
      signal: null,
    };
  };
  return { calls, git: { run } as never };
}

function repo(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'guard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'state');
  mkdirSync(dir);
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  const file = join(dir, 'guard.json');
  const saved = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
  const content = (files: Record<string, string>, section: unknown = V): Content =>
    contentOf(root, scopeOf(section), new Map(Object.entries(files)));
  const open = async (answers: Answers = {}, at: Where = AT) => {
    const { git, calls } = fakeGit(answers);
    const guard = await loadGuard({ repoRoot: root, dir, git, where: async () => at });
    return { guard, calls };
  };
  const fail = async (
    files: Record<string, string>,
    { section = V as unknown, level = 'turn-end' as Level, at = AT, answers = {} as Answers } = {},
  ) => recordFailure((await open(answers, at)).guard, content(files, section), level);
  const flags = async (files: Record<string, string>, section: unknown = V, at = AT, answers: Answers = {}) =>
    (await judge((await open(answers, at)).guard, content(files, section)))?.labels ?? null;
  return { root, dir, write, file, saved, content, open, fail, flags };
}

test('the built-in globs', async (t) => {
  const r = repo(t);
  const guarded = ['src/a.test.ts', 'tests/helper.py', 'pkg/a_test.go', 'vitest.config.ts'];
  const free = ['src/a.ts', 'openspec/specs/x/spec.md', 'src/latest.ts'];
  await r.fail(Object.fromEntries([...guarded, ...free].map((p) => [p, '1'])));
  assert.deepEqual(
    Object.keys(r.saved().items).sort(),
    [...guarded.map((p) => `file:${p}`), 'section:verify-gate'].sort(),
  );
});

test('items of a failure', async (t) => {
  const recorded = async (files: Record<string, string>, section: unknown) => {
    const r = repo(t);
    await r.fail(files, { section });
    return r.saved() && Object.keys(r.saved().items).sort();
  };
  assert.deepEqual(await recorded({ 'scripts/verify.mjs': '1' }, { command: ['node', './scripts/verify.mjs'] }), [
    'file:scripts/verify.mjs',
    'section:verify-gate',
  ]);
  assert.deepEqual(await recorded({}, { command: ['pnpm', 'test'] }), ['scripts:package.json', 'section:verify-gate']);
  assert.deepEqual(await recorded({ Makefile: '1', 'sub/Makefile': '1' }, { command: ['make', 'test'] }), [
    'file:Makefile',
    'section:verify-gate',
  ]);
  assert.equal(await recorded({ 'a.test.js': '1' }, { command: ['node'], testFiles: [] }), null);
  const tiered = {
    gates: {
      'turn-end': { commands: [{ id: 'a', command: ['node', 'a.mjs'] }] },
      'task-end': { commands: [{ id: 'b', command: ['node', 'b.mjs'] }] },
    },
  };
  assert.deepEqual(await recorded({ 'a.mjs': '1', 'b.mjs': '1' }, tiered), [
    'file:a.mjs',
    'file:b.mjs',
    'section:verify-gate',
  ]);
});

test('an absolute argv path', async (t) => {
  const r = repo(t);
  await r.fail({ 'scripts/verify.mjs': '1' }, { section: { command: ['node', join(r.root, 'scripts/verify.mjs')] } });
  assert.ok(r.saved().items['file:scripts/verify.mjs']);
});

test('the scripts digest', async (t) => {
  const r = repo(t);
  const pnpm = { command: ['pnpm', 'test'] };
  const pkg = (scripts: object, dependencies: object = {}) =>
    r.write('package.json', JSON.stringify({ scripts, dependencies }));
  pkg({ test: 'a' });
  const before = r.content({}, pnpm).scripts;
  pkg({ test: 'a' }, { x: '1' });
  assert.equal(r.content({}, pnpm).scripts, before);
  pkg({ test: 'b' });
  assert.notEqual(r.content({}, pnpm).scripts, before);
  assert.equal(r.content({}).scripts, null);

  pkg({ test: 'a' });
  await r.fail({}, { section: pnpm });
  assert.deepEqual(await r.flags({}), ['.agents/harness.json (verify-gate)']);
  pkg({ test: 'true' });
  assert.deepEqual(await r.flags({}), ['.agents/harness.json (verify-gate)', 'package.json (scripts)']);
});

test('the section digest', () => {
  const digest = (s: unknown) => scopeOf(s).digest;
  assert.equal(digest(V), digest({ ...V, timeoutSeconds: 5, maxBlocks: 1, taskFiles: ['x'] }));
  assert.equal(digest(V), digest({ ...V, base: 'origin/main', testFiles: null }));
  assert.notEqual(digest(V), digest({ command: ['node', 'w.mjs'] }));
  assert.notEqual(digest(V), digest({ ...V, base: 'main' }));
  assert.notEqual(digest(V), digest({ ...V, testFiles: ['a/**'] }));
  const gate = (command: string[], extra = {}) => ({ commands: [{ id: 'a', command }], ...extra });
  const tiered = { gates: { 'turn-end': gate(['x']), 'task-end': gate(['y']) } };
  const parsed = {
    base: 'origin/main',
    taskFiles: ['t'],
    maxBlocks: 2,
    testFiles: null,
    gates: {
      'turn-end': { timeoutSeconds: 10, commands: [{ id: 'a', command: ['x'], dependsOn: [] }] },
      'task-end': { timeoutSeconds: 9, commands: [{ id: 'a', command: ['y'], dependsOn: [] }] },
    },
  };
  assert.equal(digest(tiered), digest(parsed));
  assert.notEqual(digest(tiered), digest({ gates: { 'turn-end': gate(['x']), 'task-end': gate(['z']) } }));
  for (const broken of [undefined, 1, { gates: 1 }, { gates: { 'turn-end': { commands: 2 } } }, { command: 'x' }])
    assert.equal(typeof digest(broken), 'string');
});

test('judging', async (t) => {
  const r = repo(t);
  const start = { 'b.test.js': '1', 'a.test.js': '1' };
  await r.fail(start);
  assert.equal(await r.flags(start), null);
  assert.deepEqual(await r.flags({ 'b.test.js': '2' }), ['a.test.js', 'b.test.js']);
  assert.equal(await r.flags({ ...start, 'c.test.js': '1' }), null);

  const changed = { ...start, 'a.test.js': '2' };
  const { guard } = await r.open();
  const flagged = await judge(guard, r.content(changed));
  assert.ok(flagged);
  assert.match(flagged.key, /^flagged:[0-9a-f]{64}$/);
  assert.deepEqual(flagged.values, { 'file:a.test.js': '2' });
  acceptFlagged(guard, flagged);
  assert.equal(await r.flags(changed), null);
  assert.deepEqual(await r.flags({ ...start, 'a.test.js': '3' }), ['a.test.js']);
});

test('a second failure adds and keeps', async (t) => {
  const r = repo(t);
  await r.fail({ 'a.test.js': '1' });
  await r.fail({ 'a.test.js': '2', 'b.test.js': '1' });
  assert.equal(r.saved().items['file:a.test.js'].value, '1');
  assert.equal(r.saved().items['file:b.test.js'].value, '1');

  const { guard } = await r.open();
  const flagged = await judge(guard, r.content({ 'a.test.js': '2', 'b.test.js': '1' }));
  acceptFlagged(guard, flagged!);
  await r.fail({ 'a.test.js': '2', 'b.test.js': '1' });
  assert.equal(r.saved().items['file:a.test.js'].value, '2');
  assert.deepEqual(r.saved().accepted, {});
});

test('applies', async (t) => {
  const r = repo(t);
  await r.fail({ 'a.test.js': '1' });
  const ancestor = 'merge-base --is-ancestor h1 HEAD';
  const same = await r.open();
  assert.ok(same.guard.baseline);
  assert.deepEqual(same.calls, []);
  const other = { ...AT, branch: 'refs/heads/other' };
  assert.ok((await r.open({ [ancestor]: 0 }, other)).guard.baseline);
  const before = readFileSync(r.file, 'utf8');
  assert.equal((await r.open({ [ancestor]: 1 }, other)).guard.baseline, null);
  assert.equal(readFileSync(r.file, 'utf8'), before);
  assert.ok((await r.open({ [ancestor]: 128 }, other)).guard.baseline);
});

test('levels', async (t) => {
  const r = repo(t);
  const close = async (level: Level) => {
    closeBaseline((await r.open()).guard, level);
    return existsSync(r.file);
  };
  await r.fail({}, { level: 'task-end' });
  assert.equal(await close('turn-end'), true);
  await r.fail({}, { level: 'turn-end' });
  assert.equal(r.saved().level, 'task-end');
  assert.equal(await close('task-end'), false);
  await r.fail({}, { level: 'turn-end' });
  await r.fail({}, { level: 'task-end' });
  assert.equal(r.saved().level, 'task-end');
  rmSync(r.file);
  await r.fail({});
  assert.equal(await close('turn-end'), false);
});

const NOW: Where = { ...AT, base: 'b2' };
const tree = (commit: string) => `ls-tree -r -z ${commit}`;
const entry = (oid: string, path: string) => `100644 blob ${oid}\t${path}\0`;

test('update from the base branch', async (t) => {
  const r = repo(t);
  const path = 'a.test.js';
  await r.fail({ [path]: '100644 one' });
  const answers = { [tree('b1')]: entry('one', path), [tree('b2')]: entry('two', path) };
  assert.equal(await r.flags({ [path]: '100644 two' }, V, NOW, answers), null);
  assert.equal(await r.flags({}, V, NOW, { ...answers, [tree('b2')]: '' }), null);
  const own = { ...answers, [tree('b1')]: entry('zero', path) };
  assert.deepEqual(await r.flags({ [path]: '100644 two' }, V, NOW, own), [path]);
  assert.deepEqual(await r.flags({ [path]: '100644 three' }, V, NOW, answers), [path]);
  assert.deepEqual(await r.flags({ [path]: '100644 two' }, V, { ...NOW, base: '' }, answers), [path]);
  assert.deepEqual(await r.flags({ [path]: '100644 two' }, V, NOW, {}), [path]);
  rmSync(r.file);
  await r.fail({ [path]: '100644 one' }, { at: { ...AT, base: '' } });
  assert.deepEqual(await r.flags({ [path]: '100644 two' }, V, NOW, answers), [path]);
});

test('update from the base branch: the derived items', async (t) => {
  const r = repo(t);
  const pnpm = { command: ['pnpm', 'test'] };
  const next = { command: ['pnpm', 'test', '--run'] };
  const harness = '.agents/harness.json';
  r.write('package.json', '{"scripts":{"test":"a"}}');
  await r.fail({}, { section: pnpm });
  r.write('package.json', '{"scripts":{"test":"b"}}');
  const listing = (p: string, c: string) => entry(p, 'package.json') + entry(c, harness);
  const answers = {
    [tree('b1')]: listing('p1', 'c1'),
    [tree('b2')]: listing('p2', 'c2'),
    'show b1:package.json': '{"scripts":{"test":"a"}}',
    'show b2:package.json': '{"scripts":{"test":"b"}}',
    [`show b1:${harness}`]: JSON.stringify({ 'verify-gate': pnpm }),
    [`show b2:${harness}`]: JSON.stringify({ 'verify-gate': next }),
  };
  assert.equal(await r.flags({}, next, NOW, answers), null);
  const unreadable = { ...answers, 'show b1:package.json': 128 };
  assert.deepEqual(await r.flags({}, next, NOW, unreadable), ['package.json (scripts)']);
});

test('update from the base branch: package.json came with it', async (t) => {
  const r = repo(t);
  const pnpm = { command: ['pnpm', 'test'] };
  await r.fail({}, { section: pnpm });
  r.write('package.json', '{"scripts":{"test":"a"}}');
  const answers = {
    [tree('b1')]: '',
    [tree('b2')]: entry('p', 'package.json'),
    'show b2:package.json': '{"scripts":{"test":"a"}}',
  };
  assert.equal(await r.flags({}, pnpm, NOW, answers), null);
});

test('damaged files', async (t) => {
  const r = repo(t);
  const shapes = ['{', '{"version":2}', '{"version":1,"branch":"x","head":"y","level":"turn-end","items":1}'];
  for (const text of [...shapes, 'null']) {
    writeFileSync(r.file, text);
    assert.equal((await r.open()).guard.baseline, null, text);
  }
  const pnpm = { command: ['pnpm', 'test'] };
  assert.equal(r.content({}, pnpm).scripts, sha(''));
  r.write('package.json', '{');
  assert.equal(r.content({}, pnpm).scripts, sha('{'));
});

test('recordFailure never throws', async (t) => {
  const r = repo(t);
  writeFileSync(join(r.root, 'plain'), '');
  const { git } = fakeGit({});
  const guard = await loadGuard({ repoRoot: r.root, dir: join(r.root, 'plain', 'x'), git, where: async () => AT });
  await recordFailure(guard, r.content({}), 'turn-end');
  await recordFailure({ ...guard, where: () => Promise.reject(new Error('late')) }, r.content({}), 'turn-end');
});

test('the text', () => {
  const labels = Array.from({ length: 12 }, (_, i) => `f${i}`);
  const flagged = { labels, values: {}, key: 'k' };
  assert.equal(itemList(flagged), `${labels.slice(0, 10).join(', ')}, and 2 more`);
  const one = { labels: ['a.test.js'], values: {}, key: 'k' };
  const text =
    'verify: node v.mjs passes, but this pass does not count: what it is judged by changed after verification failed: a.test.js. Put it back and fix the code instead. If the change is right, a reviewer that edited nothing or the owner accepts it with: node .agents/harness/verify-gate/cli.mjs accept --reason "<why it is right>"';
  assert.equal(flaggedText('node v.mjs', one), text);
  assert.equal(flaggedText('node v.mjs', one, 'ticked. '), text.replace('verify: ', 'verify: ticked. '));
});

test('another configured base ref exempts nothing', async (t) => {
  const r = repo(t);
  const path = 'a.test.js';
  await r.fail({ [path]: '100644 one' });
  const answers = { [tree('b1')]: entry('one', path), [tree('b2')]: entry('two', path) };
  const moved = { ...NOW, ref: 'HEAD' };
  assert.deepEqual(await r.flags({ [path]: '100644 two' }, V, moved, answers), [path]);
});

test('an item first recorded under another base ref is never exempt', async (t) => {
  const r = repo(t);
  const path = 'b.test.js';
  await r.fail({});
  await r.fail({ [path]: '100644 one' }, { at: { ...AT, ref: 'HEAD' } });
  assert.equal(r.saved().items[`file:${path}`].base, '');
});

test('a later failure moves the baseline to its branch', async (t) => {
  const r = repo(t);
  await r.fail({ 'a.test.js': '1' });
  const other = { ...AT, branch: 'refs/heads/other', head: 'h2' };
  const ancestor = 'merge-base --is-ancestor h1 HEAD';
  await r.fail({ 'a.test.js': '1' }, { at: other, answers: { [ancestor]: 0 } });
  assert.equal(r.saved().branch, 'refs/heads/other');
  assert.equal(r.saved().head, 'h1');
});

test('each commit is listed once however many items changed', async (t) => {
  const r = repo(t);
  const paths = ['a.test.js', 'b.test.js', 'c.test.js'];
  const files = (oid: string) => Object.fromEntries(paths.map((p) => [p, `100644 ${oid}`]));
  const listing = (oid: string) => paths.map((p) => entry(oid, p)).join('');
  await r.fail(files('one'));
  const { guard, calls } = await r.open({ [tree('b1')]: listing('one'), [tree('b2')]: listing('two') }, NOW);
  assert.equal(await judge(guard, r.content(files('two'))), null);
  assert.deepEqual(calls.sort(), [tree('b1'), tree('b2')]);
});
