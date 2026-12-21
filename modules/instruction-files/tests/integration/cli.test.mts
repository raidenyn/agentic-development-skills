// instruction-files cli.mjs install/update/check (design D1, D3; spec "Install, update and check"),
// spawned against temp repos: the copied tool and its lock entry, the empty config section, a repeated
// install, an older unedited copy, an edited copy, tampered, missing and extra copies, a folder
// outside a work tree, an unknown key and another tool's section.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ASSETS, importAsset } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempDir, tempRepo } from '../../../../tests/support/temp.mts';

const CLI = join(ASSETS.instructionFiles, 'cli.mjs');
const TOOL = '.agents/harness/instruction-files';
const LOCK = '.agents/harness/lock.json';
const CONFIG = '.agents/harness.json';
// Ten lines: under the default 40-line cap, with no required line configured.
const AGENTS = '# AGENTS.md\n\none\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n';

const { checkTool } = await importAsset<typeof import('../../../hook-runtime/api/lib/install.mts')>(
  join(ASSETS.instructionFiles, 'lib', 'install.mjs'),
);

type Cleanup = () => Promise<void> | void;
const cleanups: Cleanup[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo(files: Record<string, string> = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const install = (dir: string, mode: 'install' | 'update' = 'install') =>
  runNode(CLI, [mode, '--repo', dir], { cwd: dir });
const installed = (dir: string, ...args: string[]) =>
  runNode(join(dir, TOOL, 'cli.mjs'), [...args, '--repo', dir], { cwd: dir });
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8');
const write = (dir: string, rel: string, text: string): void => {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
};
const json = (dir: string, rel: string) => JSON.parse(read(dir, rel));
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Every file under `dir`, as relative path -> text, so an installed copy compares to its assets. */
function tree(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, tree(dir, rel));
    else out[rel] = readFileSync(join(dir, rel), 'utf8');
  }
  return out;
}

test('install: a fresh install copies the tool, writes the lock and section, and check and lint pass without host config', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS });

  const out = await install(r.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /instruction-files 0\.1\.0 installed\./);

  assert.ok(existsSync(join(r.dir, TOOL, 'cli.mjs')));
  const entry = json(r.dir, LOCK).tools['instruction-files'];
  assert.equal(entry.version, '0.1.0');
  assert.equal(entry.files['cli.mjs'], sha(join(r.dir, TOOL, 'cli.mjs')));
  assert.ok(entry.files['lib/settings.mjs'], 'the tool lib is in the lock');
  assert.deepEqual(json(r.dir, CONFIG), { 'instruction-files': {} });

  for (const command of ['check', 'lint']) {
    const run = await installed(r.dir, command);
    assert.equal(run.code, 0, `${command}: ${run.stderr}`);
    assert.equal(run.stdout, 'instruction-files: ok\n', command);
  }

  for (const rel of ['.claude/settings.json', 'opencode.json'])
    assert.equal(existsSync(join(r.dir, rel)), false, `${rel} is not created`);

  const telemetry = join(process.env.HOME as string, '.config', 'agent-harness', 'telemetry.json');
  assert.equal(readFileSync(telemetry, 'utf8'), '{}\n');
});

test('install: a repeated install exits 0 and leaves the work tree clean after the first install is committed', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS });
  assert.equal((await install(r.dir)).code, 0);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'install');

  const again = await install(r.dir);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /instruction-files 0\.1\.0 is up to date\./);
  assert.equal(r.git('status', '--porcelain'), '');
});

test('update: an older unedited copy is replaced by the assets and the lock records 0.1.0', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS });
  assert.equal((await install(r.dir)).code, 0);

  // The old release: a 0.0.1 tool.json whose lock hash matches it, and one file missing from both.
  const toolJson = join(r.dir, TOOL, 'tool.json');
  writeFileSync(toolJson, `${JSON.stringify({ ...JSON.parse(readFileSync(toolJson, 'utf8')), version: '0.0.1' })}\n`);
  const lock = json(r.dir, LOCK);
  const entry = lock.tools['instruction-files'];
  entry.version = '0.0.1';
  entry.files['tool.json'] = sha(toolJson);
  delete entry.files['lib/lint.mjs'];
  write(r.dir, LOCK, `${JSON.stringify(lock, null, 2)}\n`);
  rmSync(join(r.dir, TOOL, 'lib/lint.mjs'));

  const out = await install(r.dir, 'update');
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /instruction-files 0\.1\.0 updated\./);
  assert.equal(json(r.dir, LOCK).tools['instruction-files'].version, '0.1.0');
  assert.deepEqual(tree(join(r.dir, TOOL)), tree(ASSETS.instructionFiles));

  const check = await installed(r.dir, 'check');
  assert.equal(check.code, 0, check.stderr);
});

test('update: an edited copied file is refused by name and nothing changes', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS });
  assert.equal((await install(r.dir)).code, 0);
  appendFileSync(join(r.dir, TOOL, 'cli.mjs'), '// edited\n');
  const lock = read(r.dir, LOCK);
  const copy = tree(join(r.dir, TOOL));

  const out = await install(r.dir, 'update');
  assert.equal(out.code, 1);
  assert.match(out.stderr, /instruction-files: cli\.mjs differs from the lock/);
  assert.equal(read(r.dir, LOCK), lock);
  assert.deepEqual(tree(join(r.dir, TOOL)), copy);
});

test('check: a tampered, a missing and an extra copied file each fail naming the file', async () => {
  const cases: [string, (dir: string) => void, RegExp][] = [
    [
      'tampered',
      (dir) => appendFileSync(join(dir, TOOL, 'lib/lint.mjs'), '// edited\n'),
      /instruction-files: lib\/lint\.mjs differs from the lock/,
    ],
    [
      'missing',
      (dir) => rmSync(join(dir, TOOL, 'tool.json')),
      /instruction-files: ENOENT: no such file or directory, open '.*\/tool\.json'/,
    ],
    [
      'extra',
      (dir) => write(dir, `${TOOL}/lib/extra.mjs`, '// extra\n'),
      /instruction-files: extra file lib\/extra\.mjs is not in the lock/,
    ],
  ];
  for (const [label, damage, expected] of cases) {
    const r = await repo({ 'AGENTS.md': AGENTS });
    assert.equal((await install(r.dir)).code, 0, label);
    damage(r.dir);

    const out = await installed(r.dir, 'check');
    assert.equal(out.code, 1, label);
    assert.equal(out.stdout, '', label);
    assert.match(out.stderr, expected, label);
  }
});

// A missing module stops node before the CLI's own check runs, so the `missing file` line is read
// from the built checkTool against a real installed copy (design D1).
test('check: the built checkTool names a copied file missing from the copy', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS });
  assert.equal((await install(r.dir)).code, 0);
  rmSync(join(r.dir, TOOL, 'lib/lint.mjs'));

  const problems = checkTool({ toolDir: join(r.dir, TOOL), repoRoot: r.dir }).join('\n');
  assert.match(problems, /missing file lib\/lint\.mjs/);
});

test('install: a folder outside a git work tree is refused and nothing is written', async () => {
  const dir = await tempDir();
  cleanups.push(dir.cleanup);
  assert.equal(existsSync(join(dir.dir, '.git')), false);

  const out = await runNode(CLI, ['install', '--repo', dir.dir], { cwd: dir.dir });
  assert.equal(out.code, 1);
  assert.ok(out.stderr.includes(`${dir.dir} is not a git work tree`), out.stderr);
  assert.equal(existsSync(join(dir.dir, '.agents')), false);
});

test('install and check: an unknown key is refused with no file changed, and check fails naming it', async () => {
  const bad = '{\n  "instruction-files": {"root": {"colour": 1}}\n}\n';
  const r = await repo({ 'AGENTS.md': AGENTS, [CONFIG]: bad });

  const refused = await install(r.dir);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /\.agents\/harness\.json: unknown key "colour" in "instruction-files\.root"/);
  assert.equal(read(r.dir, CONFIG), bad);
  for (const rel of [TOOL, LOCK]) assert.equal(existsSync(join(r.dir, rel)), false, rel);

  const ok = await repo({ 'AGENTS.md': AGENTS });
  assert.equal((await install(ok.dir)).code, 0);
  write(ok.dir, CONFIG, bad);
  const check = await installed(ok.dir, 'check');
  assert.equal(check.code, 1);
  assert.equal(check.stdout, '');
  assert.match(
    check.stderr,
    /instruction-files: \.agents\/harness\.json: unknown key "colour" in "instruction-files\.root"/,
  );
});

test('install: another tool section is kept and does not fail install, check or lint', async () => {
  const r = await repo({ 'AGENTS.md': AGENTS, [CONFIG]: '{\n  "other-tool": {"x": 1}\n}\n' });

  const out = await install(r.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(json(r.dir, CONFIG), { 'other-tool': { x: 1 }, 'instruction-files': {} });
  for (const command of ['check', 'lint']) {
    const run = await installed(r.dir, command);
    assert.equal(run.code, 0, `${command}: ${run.stderr}`);
  }
});
