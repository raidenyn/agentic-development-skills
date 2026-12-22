// Tests for scripts/build.mts, the build that turns modules/<module>/src/<tool>/*.mts into the .mjs files skills ship.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { BuildError, outputSources, planBuild, writeBuild } from '../../../scripts/build.mts';

const roots: string[] = [];
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

// Module m1 holds tool t1 (skill s1), m2 holds t2 (skill s2), base offers api/ files; m1 and m2 use base.
type Tools = Record<string, string[]>;
const ONE_TOOL: Tools = { t1: [] };
const TWO_TOOLS = (copy: string[]): Tools => ({ t1: copy, t2: copy });
const HOME: Record<string, [string, string]> = { t1: ['m1', 's1'], t2: ['m2', 's2'] };

function manifest(name: string, uses: string[], tools: Record<string, unknown>): string {
  return JSON.stringify({
    name,
    description: `The ${name} module.`,
    layer: 'checks',
    uses,
    external: [],
    offers: { api: [], contracts: [], extensionPoints: [] },
    specs: [],
    tools,
    misplaced: [],
  });
}

function manifests(tools: Tools): Record<string, string> {
  const files: Record<string, string> = {
    'modules/repo.json': '{"specs": []}',
    'modules/base/module.json': manifest('base', [], {}),
  };
  for (const [module, skill] of [HOME.t1!, HOME.t2!]) {
    const own = Object.fromEntries(
      Object.entries(tools)
        .filter(([tool]) => HOME[tool]![0] === module)
        .map(([tool, copy]) => [tool, { skill, copy }]),
    );
    files[`modules/${module}/module.json`] = manifest(module, ['base'], own);
    files[`modules/${module}/skills/${skill}/SKILL.md`] = `# ${skill}\n`;
  }
  return files;
}

// Writes the manifests and the files into a new temp folder and returns it.
function fixture(files: Record<string, string>, tools: Tools = ONE_TOOL): string {
  const root = mkdtempSync(join(tmpdir(), 'build-test-'));
  roots.push(root);
  for (const [rel, text] of Object.entries({ ...manifests(tools), ...files })) {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

// Builds one source file in a one-tool fixture and returns its output text.
function emit(source: string): string {
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': source });
  const out = planBuild(root).get('dist/skills/s1/assets/t1/lib/a.mjs');
  assert.ok(out, 'no output for modules/m1/src/t1/lib/a.mts');
  return out.toString('utf8');
}

function throwsBuild(fn: () => unknown, ...parts: string[]): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof BuildError, `expected BuildError, got ${String(err)}`);
    for (const part of parts) assert.ok(err.message.includes(part), `message lacks ${part}: ${err.message}`);
    return true;
  });
}

test('emits a module to the skill assets', () => {
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': 'export const a = 1;\n' });
  assert.ok(planBuild(root).has('dist/skills/s1/assets/t1/lib/a.mjs'));
});

test('copies a data file byte for byte', () => {
  const text = '{"name": "t1"}';
  const root = fixture({ 'modules/m1/src/t1/tool.json': text });
  assert.deepEqual(planBuild(root).get('dist/skills/s1/assets/t1/tool.json'), Buffer.from(text));
});

test('fails on a TypeScript file that is not .mts', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': 'export const a = 1;\n',
    'modules/m1/src/t1/b.ts': 'export const b: number = 1;\n',
  });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/b.ts');
});

test('fails on a hand-written JavaScript file', () => {
  const root = fixture({ 'modules/m1/src/t1/c.mjs': "import x from 'lodash';\nexport default x;\n" });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/c.mjs');
});

test('fails on a declaration file', () => {
  const root = fixture({ 'modules/m1/src/t1/d.d.mts': 'export declare const d: number;\n' });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/d.d.mts');
});

test('fails on a shared file that is not .mts or .json', () => {
  const root = fixture(
    { 'modules/base/api/lib/c.js': 'export const c = 1;\n', 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' },
    { t1: ['base/api/lib/c.js'] },
  );
  throwsBuild(() => planBuild(root), 'modules/base/api/lib/c.js');
});

test('a missing file', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' }, { t1: ['base/api/lib/absent.mts'] });
  throwsBuild(
    () => planBuild(root),
    't1 lists base/api/lib/absent.mts',
    'modules/base/api/lib/absent.mts does not exist',
  );
});

test('a file from a module not reached', () => {
  const root = fixture(
    { 'modules/m2/api/lib/x.mts': 'export const x = 1;\n', 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' },
    { t1: ['m2/api/lib/x.mts'] },
  );
  throwsBuild(() => planBuild(root), 'm2/api/lib/x.mts', 't1');
});

test('a tool without copied files', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' });
  assert.deepEqual([...planBuild(root).keys()].sort(), [
    'dist/skills/s1/SKILL.md',
    'dist/skills/s1/assets/t1/a.mjs',
    'dist/skills/s2/SKILL.md',
  ]);
});

test('a tool names a skill of another module', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' });
  writeFileSync(join(root, 'modules/m1/module.json'), manifest('m1', ['base'], { t1: { skill: 's2', copy: [] } }));
  throwsBuild(() => planBuild(root), 't1', 's2');
});

test('a type-only import of an unlisted file', () => {
  const root = fixture({
    'modules/base/api/lib/h.types.mts': 'export interface H { a: number }\n',
    'modules/m1/src/t1/a.mts':
      "import type { H } from '../../../base/api/lib/h.types.mts';\nexport const h: H = { a: 1 };\n",
  });
  assert.ok(planBuild(root).has('dist/skills/s1/assets/t1/a.mjs'));
});

test('an import between copied files of two modules', () => {
  const root = fixture(
    {
      'modules/base/api/lib/install.mts': "export { t } from '../../../m2/api/lib/telemetry.mts';\n",
      'modules/m2/api/lib/telemetry.mts': 'export const t = 1;\n',
      'modules/m1/src/t1/a.mts': "export { t } from '../../../base/api/lib/install.mts';\n",
    },
    { t1: ['base/api/lib/install.mts', 'm2/api/lib/telemetry.mts'] },
  );
  writeFileSync(
    join(root, 'modules/m1/module.json'),
    manifest('m1', ['base', 'm2'], {
      t1: { skill: 's1', copy: ['base/api/lib/install.mts', 'm2/api/lib/telemetry.mts'] },
    }),
  );
  writeFileSync(join(root, 'modules/m2/module.json'), manifest('m2', [], {}));
  const plan = planBuild(root);
  assert.ok(plan.get('dist/skills/s1/assets/t1/lib/install.mjs')?.toString().includes("from './telemetry.mjs'"));
  assert.ok(plan.get('dist/skills/s1/assets/t1/a.mjs')?.toString().includes("from './lib/install.mjs'"));
});

test('two copied files collide', () => {
  const root = fixture(
    {
      'modules/base/api/lib/state.mts': 'export const s = 1;\n',
      'modules/m2/api/lib/state.mts': 'export const s = 2;\n',
      'modules/m1/src/t1/a.mts': 'export const a = 1;\n',
    },
    { t1: ['base/api/lib/state.mts', 'm2/api/lib/state.mts'] },
  );
  writeFileSync(
    join(root, 'modules/m1/module.json'),
    manifest('m1', ['base', 'm2'], { t1: { skill: 's1', copy: ['base/api/lib/state.mts', 'm2/api/lib/state.mts'] } }),
  );
  throwsBuild(() => planBuild(root), 'dist/skills/s1/assets/t1/lib/state.mjs');
});

test('an unlisted tool folder', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': 'export const a = 1;\n',
    'modules/m1/src/t9/b.mts': 'export const b = 1;\n',
  });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t9 is not listed in modules/m1/module.json');
});

test('emits a shared file into every tool that lists it', () => {
  const root = fixture(
    {
      'modules/base/api/lib/c.mts': 'export const c = 1;\n',
      'modules/m1/src/t1/a.mts': "export { c } from '../../../base/api/lib/c.mts';\n",
      'modules/m1/src/t1/lib/x.mts': "export { c } from '../../../../base/api/lib/c.mts';\n",
      'modules/m2/src/t2/a.mts': "export { c } from '../../../base/api/lib/c.mts';\n",
    },
    TWO_TOOLS(['base/api/lib/c.mts']),
  );
  const plan = planBuild(root);
  const one = plan.get('dist/skills/s1/assets/t1/lib/c.mjs');
  const two = plan.get('dist/skills/s2/assets/t2/lib/c.mjs');
  assert.ok(one && two);
  assert.deepEqual(one, two);
  // Both tool files, nested and top-level, get the emitted in-tool copy.
  assert.ok(plan.get('dist/skills/s1/assets/t1/a.mjs')?.toString().includes("from './lib/c.mjs'"));
  assert.ok(plan.get('dist/skills/s1/assets/t1/lib/x.mjs')?.toString().includes("from './c.mjs'"));
  assert.ok(plan.get('dist/skills/s2/assets/t2/a.mjs')?.toString().includes("from './lib/c.mjs'"));
});

test('fails on an unlisted shared import through planBuild', () => {
  const root = fixture({
    'modules/base/api/lib/other.mts': 'export const o = 1;\n',
    'modules/m1/src/t1/lib/other.mts': 'export const o = 2;\n',
    'modules/m1/src/t1/lib/x.mts': "export { o } from '../../../../base/api/lib/other.mts';\n",
  });
  throwsBuild(
    () => planBuild(root),
    'modules/m1/src/t1/lib/x.mts',
    '../../../../base/api/lib/other.mts',
    'base/api/lib/other.mts',
  );
});

test('fails when a shared file imports a shared file the tool does not list', () => {
  const root = fixture(
    {
      'modules/base/api/lib/a.mts': "export { b } from './b.mts';\nexport const a = 1;\n",
      'modules/base/api/lib/b.mts': 'export const b = 1;\n',
      'modules/m1/src/t1/main.mts': 'export {};\n',
    },
    { t1: ['base/api/lib/a.mts'] },
  );
  throwsBuild(() => planBuild(root), 'dist/skills/s1/assets/t1/lib/a.mjs', './b.mjs');
});

test('fails on a shared and own file collision', () => {
  const root = fixture(
    { 'modules/base/api/lib/c.mts': 'export const c = 1;\n', 'modules/m1/src/t1/lib/c.mts': 'export const c = 2;\n' },
    { t1: ['base/api/lib/c.mts'] },
  );
  throwsBuild(() => planBuild(root), 'dist/skills/s1/assets/t1/lib/c.mjs');
});

test('rewrites import specifiers', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': "import { b } from './b.mts';\nexport const a = b;\n",
    'modules/m1/src/t1/b.mts': 'export const b = 1;\n',
  });
  assert.ok(planBuild(root).get('dist/skills/s1/assets/t1/a.mjs')?.toString().includes("from './b.mjs'"));
});

test('rewrites every specifier form', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': [
      "export * from './b.mts';",
      "import './b.mts';",
      'import {',
      '  b,',
      '  b as c,',
      "} from './b.mts';",
      "export const d = async () => await import('./b.mts');",
      'export const e = [b, c];',
      '',
    ].join('\n'),
    'modules/m1/src/t1/b.mts': 'export const b = 1;\n',
  });
  // The first line is the header, which names the source file.
  const out = (planBuild(root).get('dist/skills/s1/assets/t1/a.mjs')?.toString() ?? '').split('\n').slice(1).join('\n');
  assert.ok(!out.includes('.mts'), out);
  assert.equal(out.split("'./b.mjs'").length - 1, 4, out);
});

test('leaves a non-specifier string alone', () => {
  assert.ok(emit("export const s = 'run scripts/build.mts';\n").includes("'run scripts/build.mts'"));
});

test('fails on a template-literal dynamic import', () => {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is TypeScript source that holds a template literal
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': 'export const load = (n: string) => import(`./${n}.mts`);\n' });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/lib/a.mts');
});

test('fails on an npm-package specifier', () => {
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': "import ts from 'typescript';\nexport const v = ts;\n" });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/lib/a.mts', 'typescript');
});

test('fails on a cross-tool import', () => {
  const root = fixture(
    {
      'modules/m1/src/t1/lib/only-t1.mts': 'export const x = 1;\n',
      'modules/m2/src/t2/a.mts': "import { x } from '../../../m1/src/t1/lib/only-t1.mts';\nexport const y = x;\n",
    },
    TWO_TOOLS([]),
  );
  throwsBuild(() => planBuild(root), 'dist/skills/s2/assets/t2/a.mjs');
});

test('fails on an unresolved specifier', () => {
  const root = fixture({
    'modules/m1/src/t1/lib/a.mts': "import { x } from './x.types.mts';\nexport const y = x;\n",
    'modules/m1/src/t1/lib/x.types.mts': 'export const x = 1;\n',
  });
  throwsBuild(() => planBuild(root), 'dist/skills/s1/assets/t1/lib/a.mjs', './x.types.mjs');
});

test('does not emit a type-only file', () => {
  const root = fixture({
    'modules/m1/src/t1/lib/a.mts': "import type { H } from './h.types.mts';\nexport const h: H = { a: 1 };\n",
    'modules/m1/src/t1/lib/h.types.mts': 'export interface H { a: number }\n',
  });
  const keys = [...planBuild(root).keys()];
  assert.ok(!keys.some((k) => k.endsWith('h.types.mjs')), keys.join(', '));
  assert.ok(keys.includes('dist/skills/s1/assets/t1/lib/a.mjs'));
});

test('starts each module with the header', () => {
  const first = emit('export const a = 1;\n').split('\n')[0];
  assert.equal(first, '// Generated from modules/m1/src/t1/lib/a.mts by scripts/build.mts. Do not edit.');
});

test('keeps comments and blank lines', () => {
  const out = emit(
    ['export function f(): number {', '  // first', '  const a = 1;', '', '  return a;', '}', ''].join('\n'),
  );
  assert.match(out, /\/\/ first\n {2}const a = 1;\n\n {2}return a;/);
});

test('removes type syntax', () => {
  const out = emit(
    [
      "import type { Stats } from 'node:fs';",
      'interface Opts {',
      '  name: string;',
      '}',
      'export function f(opts: Opts, s?: Stats): number {',
      '  const n = opts.name as string;',
      '  return (n.length satisfies number) + (s ? 1 : 0);',
      '}',
      '',
    ].join('\n'),
  );
  for (const word of ['interface', ': string', 'satisfies', 'import type']) assert.ok(!out.includes(word), out);
  const dir = mkdtempSync(join(tmpdir(), 'build-check-'));
  roots.push(dir);
  writeFileSync(join(dir, 'a.mjs'), out);
  const r = spawnSync(process.execPath, ['--check', join(dir, 'a.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('names the file on a syntax error', () => {
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': 'export const = ;\n' });
  throwsBuild(() => planBuild(root), 'modules/m1/src/t1/lib/a.mts');
});

test('emits LF for a CRLF source', () => {
  const out = emit('export const a = 1;\r\n\r\nexport const b = 2;\r\n');
  assert.ok(!out.includes('\r'));
});

test('says to run pnpm install when Biome is missing', () => {
  const root = fixture({ 'modules/m1/src/t1/lib/a.mts': 'export const a = 1;\n' });
  throwsBuild(() => planBuild(root, { biomeBin: join(root, 'no-such-biome') }), 'pnpm install');
});

test('write deletes stale files', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' });
  writeBuild(root);
  writeFileSync(join(root, 'dist/skills/s1/assets/t1/old.mjs'), 'export {};\n');
  writeBuild(root);
  assert.ok(!existsSync(join(root, 'dist/skills/s1/assets/t1/old.mjs')));
});

test('a second build changes nothing', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n', 'modules/m1/src/t1/tool.json': '{}' });
  assert.ok(writeBuild(root).length > 0);
  assert.deepEqual(writeBuild(root), []);
});

test('writeBuild writes exactly the files outputSources lists', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': 'export const a = 1;\n',
    'modules/m1/src/t1/tool.json': '{}',
    'modules/m1/skills/s1/references/r.md': 'r\n',
  });
  assert.deepEqual(writeBuild(root), [...outputSources(root).keys()].sort());
});

test('skill files are byte copies', () => {
  const bytes = Buffer.from([0, 255, 13, 10, 1]);
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' });
  writeFileSync(join(root, 'modules/m1/skills/s1/references.bin'), bytes);
  writeBuild(root);
  assert.deepEqual(readFileSync(join(root, 'dist/skills/s1/references.bin')), bytes);
  assert.equal(readFileSync(join(root, 'dist/skills/s1/SKILL.md'), 'utf8'), '# s1\n');
});

test('a source file where a tool is built throws', () => {
  const root = fixture({
    'modules/m1/src/t1/a.mts': 'export const a = 1;\n',
    'modules/m1/skills/s1/assets/t1/cli.mjs': 'export {};\n',
  });
  throwsBuild(() => writeBuild(root), 'modules/m1/skills/s1/assets/t1/cli.mjs');
});

test('a symlink in a skill folder throws', () => {
  const root = fixture({ 'modules/m1/src/t1/a.mts': 'export const a = 1;\n' });
  symlinkSync(join(root, 'modules/m1/skills/s1/SKILL.md'), join(root, 'modules/m1/skills/s1/link.md'));
  throwsBuild(() => writeBuild(root), 'modules/m1/skills/s1/link.md');
});

test('the next build removes output of a deleted source and a deleted skill', () => {
  const root = fixture(
    { 'modules/m1/src/t1/a.mts': 'export const a = 1;\n', 'modules/m2/src/t2/b.mts': 'export const b = 1;\n' },
    TWO_TOOLS([]),
  );
  writeBuild(root);
  rmSync(join(root, 'modules/m1/src/t1/a.mts'));
  writeFileSync(join(root, 'modules/m1/src/t1/c.mts'), 'export const c = 1;\n');
  rmSync(join(root, 'modules/m2/skills'), { recursive: true });
  writeFileSync(join(root, 'modules/m2/module.json'), manifest('m2', ['base'], {}));
  rmSync(join(root, 'modules/m2/src'), { recursive: true });
  writeBuild(root);
  assert.ok(!existsSync(join(root, 'dist/skills/s1/assets/t1/a.mjs')));
  assert.ok(existsSync(join(root, 'dist/skills/s1/assets/t1/c.mjs')));
  assert.ok(!existsSync(join(root, 'dist/skills/s2')));
});

test('the build runs when it is started through a symlinked folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-link-'));
  roots.push(root);
  const link = join(root, 'repo');
  symlinkSync(join(import.meta.dirname, '..', '..', '..'), link);
  // An unknown argument is refused before anything is written, so the real dist/ stays untouched.
  const run = spawnSync(process.execPath, [join(link, 'scripts', 'build.mts'), '--nope'], { encoding: 'utf8' });
  assert.match(run.stderr, /unknown argument --nope/);
  assert.notEqual(run.status, 0);
});
