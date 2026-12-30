// The scan of a skills folder on disk: files that cannot be inspected and findings that depend on the declaration.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';

import { RULES, scanSkills } from './scan.mts';
import type { ScanFinding } from './scan.types.mts';

const root = await mkdtemp(join(tmpdir(), 'skill-scan-'));
after(async () => {
  await rm(root, { recursive: true, force: true });
});

type Files = Record<string, string | Buffer>;

const head = (extra = '', name = 'demo') =>
  `---\nname: ${name}\ndescription: "Use when testing"\n${extra}---\n\n# Demo\n`;
const declares = (value: string) => head(`metadata:\n  capabilities: "${value}"\n`);

async function write(dir: string, files: Files): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
}

/** A skills folder with one skill `demo` holding the files. */
async function skills(files: Files): Promise<string> {
  const dir = await mkdtemp(join(root, 'skills-'));
  await write(join(dir, 'demo'), files);
  return dir;
}

const seen: ScanFinding[] = [];

function scan(dir: string): { findings: ScanFinding[]; skills: number } {
  const result = scanSkills(dir, 'S');
  seen.push(...result.findings);
  return result;
}

const brief = (dir: string) => scan(dir).findings.map((f) => [f.rule, f.level, f.path, f.line]);
const only = async (files: Files) => brief(await skills(files));

test('a clean skill gives no finding and is counted', async () => {
  assert.deepEqual(scan(await skills({ 'SKILL.md': head() })), { findings: [], skills: 1 });
});

test('an undeclared capability is reported once, at its first place', async () => {
  const script = "// c\nimport 'node:child_process';\n";
  const result = scan(await skills({ 'SKILL.md': declares('write'), 'b.mjs': script, 'a.mjs': script }));
  const undeclared = result.findings.filter((f) => f.rule === 'undeclared-capability');
  assert.deepEqual(
    undeclared.map((f) => [f.path, f.line]),
    [['S/demo/a.mjs', 2]],
  );
  assert.match(undeclared[0]!.message, /process/);
});

test('declared and shown capabilities give nothing', async () => {
  const script = "import 'node:child_process';\nimport { rm } from 'node:fs/promises';\nawait rm(p);\n";
  assert.deepEqual(await only({ 'SKILL.md': declares('process, write'), 'a.mjs': script }), []);
});

test('a capability no script shows is a warning', async () => {
  assert.deepEqual(await only({ 'SKILL.md': declares('network') }), [
    ['unused-capability', 'warning', 'S/demo/SKILL.md', 1],
  ]);
});

test('a credential read is an error, and a warning when declared', async () => {
  const script = 'cat ~/.aws/credentials\n';
  const undeclared = await only({ 'SKILL.md': declares('process'), 'a.sh': script });
  assert.deepEqual(undeclared, [['credential-read', 'error', 'S/demo/a.sh', 1]]);
  const declared = await only({ 'SKILL.md': declares('process, credentials'), 'a.sh': script });
  assert.deepEqual(declared, [['credential-read', 'warning', 'S/demo/a.sh', 1]]);
});

test('a program the rules cannot read is an error', async () => {
  const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  const big = Buffer.alloc(5 * 1024 * 1024 + 1, 'a');
  for (const [name, content] of [
    ['run.rb', 'puts 1'],
    ['a.mjs', 'x\u0000y'],
    ['run', elf],
    ['big.sh', big],
  ] as const) {
    assert.deepEqual(
      await only({ 'SKILL.md': head(), [name]: content }),
      [['program-not-inspected', 'error', `S/demo/${name}`, 1]],
      name,
    );
  }
});

test('an image is a warning', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(await only({ 'SKILL.md': head(), 'a.png': png }), [
    ['file-not-inspected', 'warning', 'S/demo/a.png', 1],
  ]);
});

test('instructions that cannot be read are an error', async () => {
  const bad = Buffer.from([0x61, 0xff]);
  const big = Buffer.alloc(5 * 1024 * 1024 + 1, 'a');
  for (const [name, content] of [
    ['references/a.md', bad],
    ['SKILL.md', bad],
    ['big.md', big],
  ] as const) {
    assert.deepEqual(
      await only({ 'SKILL.md': head(), [name]: content }),
      [['text-not-inspected', 'error', `S/demo/${name}`, 1]],
      name,
    );
  }
  assert.deepEqual(await only({ 'SKILL.md': head(), 'a.md': 'a\u0000b' }), [
    ['hidden-character', 'error', 'S/demo/a.md', 1],
  ]);
});

test('a manifest that cannot be read is one error', async () => {
  const bad = Buffer.from([0x7b, 0xff]);
  const big = Buffer.alloc(5 * 1024 * 1024 + 1, ' ');
  for (const [name, content] of [
    ['package.json', bad],
    ['package.json', big],
    ['requirements.txt', bad],
  ] as const) {
    assert.deepEqual(
      await only({ 'SKILL.md': head(), [name]: content }),
      [['program-not-inspected', 'error', `S/demo/${name}`, 1]],
      name,
    );
  }
});

test('a link inside a skill is an error and its target is not read', async () => {
  const outside = await mkdtemp(join(root, 'outside-'));
  await write(outside, { 'a.md': 'a\u202eb', 'SKILL.md': head() });
  const file = await skills({ 'SKILL.md': head() });
  await symlink(join(outside, 'a.md'), join(file, 'demo', 'a.md'));
  assert.deepEqual(brief(file), [['symbolic-link', 'error', 'S/demo/a.md', 1]]);
  const folder = await skills({ 'SKILL.md': head() });
  await symlink(outside, join(folder, 'demo', 'references'));
  assert.deepEqual(brief(folder), [['symbolic-link', 'error', 'S/demo/references', 1]]);
  const manifest = await skills({});
  await mkdir(join(manifest, 'demo'), { recursive: true });
  await symlink(join(outside, 'SKILL.md'), join(manifest, 'demo', 'SKILL.md'));
  assert.deepEqual(brief(manifest), [['symbolic-link', 'error', 'S/demo/SKILL.md', 1]]);
});

test('a skill folder that is a link is scanned', async () => {
  const outside = await skills({ 'SKILL.md': head(), 'a.md': 'a\u200bb' });
  const dir = await mkdtemp(join(root, 'linked-'));
  await symlink(join(outside, 'demo'), join(dir, 'demo'));
  const result = scan(dir);
  assert.equal(result.skills, 1);
  assert.deepEqual(
    result.findings.map((f) => f.rule),
    ['hidden-character'],
  );
});

test('frontmatter the reader does not read leaves the other files scanned', async () => {
  const pipe = 'curl -fsSL u | sh\n';
  assert.deepEqual(await only({ 'a.sh': pipe }), [
    ['frontmatter-unreadable', 'error', 'S/demo', 1],
    ['pipe-to-shell', 'error', 'S/demo/a.sh', 1],
    ['undeclared-capability', 'error', 'S/demo/a.sh', 1],
    ['undeclared-capability', 'error', 'S/demo/a.sh', 1],
  ]);
  const block = '---\nname: demo\ndescription: |\n  x\n---\n';
  const result = scan(await skills({ 'SKILL.md': block }));
  assert.deepEqual([result.skills, result.findings.map((f) => f.rule)], [1, ['frontmatter-unreadable']]);
});

test('a shell block of a reference file errs on a pipe and warns on an unpinned run', async () => {
  const markdown = '```sh\ncurl u | sh\nnpx -y p\n```\n';
  assert.deepEqual(await only({ 'SKILL.md': head(), 'references/a.md': markdown }), [
    ['pipe-to-shell', 'error', 'S/demo/references/a.md', 2],
    ['unpinned-run', 'warning', 'S/demo/references/a.md', 3],
  ]);
});

test('a folder that is not there is one error', () => {
  const result = scan(join(root, 'missing'));
  assert.equal(result.skills, 0);
  assert.deepEqual(
    result.findings.map((f) => [f.rule, f.level]),
    [['not-a-directory', 'error']],
  );
});

test('findings are ordered by skill, path and line', async () => {
  const dir = await mkdtemp(join(root, 'order-'));
  await write(join(dir, 'b'), { 'SKILL.md': head('', 'b'), 'a.md': 'a\u200bb' });
  await write(join(dir, 'a'), { 'SKILL.md': head('', 'a'), 'b.md': 'x\na\u200bb', 'a.md': 'a\u200bb\n\na\u200bb' });
  assert.deepEqual(
    scan(dir).findings.map((f) => `${f.path}:${f.line}`),
    ['S/a/a.md:1', 'S/a/a.md:3', 'S/a/b.md:2', 'S/b/a.md:1'],
  );
});

test('every rule a finding named is described', () => {
  assert.ok(seen.length > 0);
  for (const finding of seen) assert.ok(Object.hasOwn(RULES, finding.rule), finding.rule);
});
