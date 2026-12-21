// Builds the shipped harness tools: modules/<module>/src/<tool>/*.mts → modules/<module>/skills/<skill>/assets/<tool>/*.mjs,
// with the tools listed in each modules/<module>/module.json.
// Each module is type-stripped, has its relative .mts specifiers rewritten to .mjs, is formatted
// with Biome and gets a "generated" header. The output is committed; `--check` fails when it
// differs from a fresh build. See openspec/changes/archive/2026-11-25-add-typescript-build-system/design.md (D2, D3).
//
// Usage: node scripts/build.mts [--check]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModules } from './modules/manifest.mts';
import type { ModuleSet } from './modules/manifest.types.mts';

/** One tool of one module: where its source is, which api/ files it copies and where it is emitted. */
export interface ToolPlan {
  module: string;
  tool: string;
  skill: string;
  copy: string[];
  sourceDir: string;
  assetsDir: string;
}
export type ProblemKind = 'differs' | 'missing' | 'stale';
// path is relative to root, with POSIX separators.
export interface Problem {
  path: string;
  kind: ProblemKind;
}
export interface BuildOptions {
  biomeBin?: string;
  biomeConfigDir?: string;
}
export class BuildError extends Error {}

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BIOME = join(REPO, 'node_modules', '.bin', 'biome');
const MODULES = 'modules';
const API = /^modules\/([^/]+)\/api\/(.+)$/;
const TOOL_SRC = /^modules\/([^/]+)\/src\/([^/]+)\/(.+)$/;
const RELATIVE = /^\.\.?\//;

const header = (sourcePath: string) => `// Generated from ${sourcePath} by scripts/build.mts. Do not edit.\n`;
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// Specifier positions: `from '…'`, a bare `import '…'`, and `import('…')`.
const SPECIFIER = /(\bfrom\s*|\bimport\s*|\bimport\s*\(\s*)(['"])([^'"\n]+)\2/g;
const TEMPLATE_IMPORT = /\bimport\s*\(\s*`(\.\.?\/[^`]*)`/;

// The path from `fromDir` to `target`, both POSIX and relative to the tool's output folder, always
// starting with `./` or `../`.
function relativeSpecifier(fromDir: string, target: string): string {
  const rel = posix.relative(fromDir === '' ? '.' : fromDir, target);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

// Where a source file sits inside its tool's output: a tool file at its path under the tool folder,
// a copied api/ file at its path under api/.
function outRel(sourcePath: string): string {
  const tool = TOOL_SRC.exec(sourcePath);
  if (tool) return tool[3]!;
  return API.exec(sourcePath)?.[2] ?? sourcePath;
}

// The output path inside the tool of an import's target, or null when the target is not emitted into it.
function emittedRel(target: string, sourcePath: string, spec: string, copied: readonly string[]): string | null {
  const tool = TOOL_SRC.exec(sourcePath);
  const api = API.exec(target);
  if (api) {
    const key = `${api[1]}/api/${api[2]}`;
    if (tool && !copied.includes(key)) {
      throw new BuildError(`${sourcePath} imports ${spec}, but its tool does not list ${key} in copy`);
    }
    return api[2]!;
  }
  const own = tool ? `${MODULES}/${tool[1]}/src/${tool[2]}/` : null;
  return own && target.startsWith(own) ? target.slice(own.length) : null;
}

/**
 * Rewrites relative specifiers ending in .mts to .mjs, and an api/ file's real path to the copy emitted
 * into the same tool (`copied` holds `<module>/api/<rel>` paths). Throws BuildError on an api/ import the
 * tool does not copy, or on a relative dynamic import that is not a string literal.
 */
export function rewriteSpecifiers(js: string, sourcePath: string, copied: readonly string[] = []): string {
  const template = TEMPLATE_IMPORT.exec(js);
  if (template) {
    throw new BuildError(
      `${sourcePath}: dynamic import of a template literal (\`${template[1]}\`) cannot be rewritten; use a string literal`,
    );
  }
  const fromDir = posix.dirname(outRel(sourcePath));
  const sourceDir = posix.dirname(sourcePath);
  return js.replace(SPECIFIER, (whole, lead: string, quote: string, spec: string) => {
    if (!RELATIVE.test(spec) || !spec.endsWith('.mts')) return whole;
    const rel = emittedRel(posix.normalize(posix.join(sourceDir, spec)), sourcePath, spec, copied);
    const out = rel === null ? spec : relativeSpecifier(fromDir, rel);
    return `${lead}${quote}${out.slice(0, -4)}.mjs${quote}`;
  });
}

// stripTypeScriptTypes is experimental and warns on every call; silence only that warning.
function strip(source: string, sourcePath: string): string {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning.message;
    const name = typeof warning === 'string' ? (isObject(rest[0]) ? rest[0].type : rest[0]) : warning.name;
    if (name === 'ExperimentalWarning' && text.includes('stripTypeScriptTypes')) return;
    (original as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return stripTypeScriptTypes(source, { mode: 'strip' });
  } catch (err) {
    throw new BuildError(`${sourcePath}: ${errText(err)}`);
  } finally {
    process.emitWarning = original;
  }
}

// Stripping keeps line positions, so a line that held only types becomes blank. Drop those lines
// and keep the blank lines the source already had.
function dropTypeOnlyLines(source: string, stripped: string): string {
  const before = source.split('\n');
  const after = stripped.split('\n');
  return after.filter((line, i) => line.trim() !== '' || (before[i] ?? '').trim() === '').join('\n');
}

// Formatting is one Biome process per module, most of a build's time. Its output is cached under
// node_modules/.cache, keyed by everything that decides it: the input, the path Biome sees, the
// Biome config and the Biome install. A cache that cannot be read or written is skipped.
function fileStamp(path: string): string {
  try {
    const stat = statSync(path);
    return `${path}:${stat.size}:${stat.mtimeMs}`;
  } catch {
    return `${path}:missing`;
  }
}

function readOr(path: string, fallback: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return fallback;
  }
}

function formatKey(js: string, stdinPath: string, biomeBin: string, biomeConfigDir: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        js,
        stdinPath,
        fileStamp(biomeBin),
        readOr(join(biomeConfigDir, 'biome.json'), ''),
        readOr(join(biomeConfigDir, 'node_modules', '@biomejs', 'biome', 'package.json'), ''),
      ]),
    )
    .digest('hex');
}

function cachedFormat(js: string, sourcePath: string, biomeBin: string, biomeConfigDir: string): string {
  const stdinPath = sourcePath.replace(/\.mts$/, '.mjs');
  const cache = join(REPO, 'node_modules', '.cache', 'build-format');
  const file = join(cache, formatKey(js, stdinPath, biomeBin, biomeConfigDir));
  const hit = readOr(file, '');
  if (hit !== '') return hit;
  const out = format(js, sourcePath, biomeBin, biomeConfigDir);
  try {
    mkdirSync(cache, { recursive: true });
    writeFileSync(file, out);
  } catch {}
  return out;
}

function format(js: string, sourcePath: string, biomeBin: string, biomeConfigDir: string): string {
  // Biome is given the source-side path: output folders are ignored in biome.json.
  const stdinPath = sourcePath.replace(/\.mts$/, '.mjs');
  const r = spawnSync(biomeBin, ['format', `--config-path=${biomeConfigDir}`, `--stdin-file-path=${stdinPath}`], {
    cwd: biomeConfigDir,
    input: js,
    encoding: 'utf8',
  });
  if (r.error) {
    const code = (r.error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new BuildError('Biome is not installed: run pnpm install --frozen-lockfile');
    throw new BuildError(`${sourcePath}: cannot run Biome: ${r.error.message}`);
  }
  if (r.status !== 0)
    throw new BuildError(`${sourcePath}: Biome could not format the output:\n${r.stderr || r.stdout}`);
  return r.stdout;
}

/** Strip, rewrite, format, add the header. sourcePath is relative to root, for the header and for errors. */
export function emitModule(
  source: string,
  sourcePath: string,
  biomeBin: string,
  biomeConfigDir: string,
  copied: readonly string[] = [],
): string {
  const lf = source.replace(/\r\n/g, '\n');
  const js = rewriteSpecifiers(dropTypeOnlyLines(lf, strip(lf, sourcePath)), sourcePath, copied);
  return header(sourcePath) + cachedFormat(js, sourcePath, biomeBin, biomeConfigDir);
}

/** The module and every module it reaches through `uses`. */
export function reachable(set: ModuleSet, from: string): Set<string> {
  const seen = new Set<string>();
  const queue = [from];
  while (queue.length > 0) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    queue.push(...(set.modules.get(name)?.uses ?? []));
  }
  return seen;
}

const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

// Every folder under modules/<module>/src/ must be a tool of that module's manifest.
function checkToolFolders(root: string, set: ModuleSet, module: string): void {
  const src = join(root, MODULES, module, 'src');
  if (!isDir(src)) return;
  const tools = set.modules.get(module)!.tools;
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && !(entry.name in tools)) {
      throw new BuildError(`${MODULES}/${module}/src/${entry.name} is not listed in ${MODULES}/${module}/module.json`);
    }
  }
}

// Each copied file comes from a module the tool's module reaches, and exists.
function checkCopy(root: string, set: ModuleSet, module: string, tool: string, copy: string[]): void {
  const reached = reachable(set, module);
  for (const entry of copy) {
    const from = /^([^/]+)\/api\/.+$/.exec(entry)?.[1];
    if (from === undefined || !reached.has(from)) {
      throw new BuildError(`${tool} lists ${entry}, but ${module} does not reach ${from ?? entry} through uses`);
    }
    if (!existsSync(join(root, MODULES, entry))) {
      throw new BuildError(`${tool} lists ${entry}, but ${MODULES}/${entry} does not exist`);
    }
  }
}

function toolPlan(root: string, set: ModuleSet, module: string, tool: string): ToolPlan {
  const entry = set.modules.get(module)!.tools[tool]!;
  const sourceDir = `${MODULES}/${module}/src/${tool}`;
  if (!isDir(join(root, sourceDir))) throw new BuildError(`${sourceDir} not found`);
  if (!existsSync(join(root, MODULES, module, 'skills', entry.skill, 'SKILL.md'))) {
    throw new BuildError(`tool ${tool} names skill ${entry.skill}, which ${MODULES}/${module}/skills/ does not hold`);
  }
  checkCopy(root, set, module, tool, entry.copy);
  const assetsDir = `${MODULES}/${module}/skills/${entry.skill}/assets/${tool}`;
  return { module, tool, skill: entry.skill, copy: [...entry.copy], sourceDir, assetsDir };
}

/** Every tool of every module, from the manifests. Throws BuildError on an invalid manifest or tool entry. */
export function readTools(root: string): ToolPlan[] {
  const set = loadModules(root);
  const bad = set.findings.find((f) => f.file.endsWith('module.json'));
  if (bad) throw new BuildError(`${bad.file}: invalid manifest (${bad.target})`);
  const plans: ToolPlan[] = [];
  for (const module of [...set.modules.keys()].sort()) {
    checkToolFolders(root, set, module);
    for (const tool of Object.keys(set.modules.get(module)!.tools).sort())
      plans.push(toolPlan(root, set, module, tool));
  }
  return plans;
}

// Files under dir, as sorted POSIX paths relative to dir. Dotfiles are skipped.
function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const childRel = rel ? posix.join(rel, entry.name) : entry.name;
      if (entry.isDirectory()) walk(join(abs, entry.name), childRel);
      else if (entry.isFile()) out.push(childRel);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out.sort();
}

// Only .mts modules are emitted and only .json data is copied: any other file (a .ts, a hand-written
// .mjs, a declaration file) would ship unchecked, so it is an error. *.types.mts is never emitted.
export function buildable(rel: string, source: string): boolean {
  // Tests and type-only files never ship, whatever a tool folder happens to hold.
  if (rel.endsWith('.types.mts')) return false;
  if (rel.endsWith('.test.mts')) return false;
  if (rel.endsWith('.mts') && !rel.endsWith('.d.mts')) return true;
  if (rel.endsWith('.json')) return true;
  throw new BuildError(
    `${source}: only .mts modules and .json data can be built; rename it or move it out of the tool`,
  );
}

const outName = (rel: string) => (rel.endsWith('.mts') ? `${rel.slice(0, -4)}.mjs` : rel);

// Every relative specifier must name a file emitted into the same tool; any other must be a node: built-in.
function checkSpecifiers(tool: string, dir: string, files: Map<string, { text: string; source: string }>): void {
  for (const [rel, { text, source }] of files) {
    if (!rel.endsWith('.mjs')) continue;
    for (const match of text.matchAll(SPECIFIER)) {
      const spec = match[3] ?? '';
      if (RELATIVE.test(spec)) {
        const target = posix.normalize(posix.join(posix.dirname(rel), spec));
        if (!files.has(target)) {
          throw new BuildError(
            `${posix.join(dir, rel)} (from ${source}) imports ${spec}, which is not emitted into ${tool}`,
          );
        }
      } else if (!spec.startsWith('node:')) {
        throw new BuildError(
          `${source} imports '${spec}': shipped code may import only node: built-ins and files of its own tool`,
        );
      }
    }
  }
}

// output path relative to the tool's assets folder -> source path relative to root
function toolSources(root: string, plan: ToolPlan): Map<string, string> {
  const sources = new Map<string, string>();
  const add = (rel: string, source: string) => {
    const out = outName(rel);
    if (sources.has(out)) {
      throw new BuildError(
        `${posix.join(plan.assetsDir, out)} would be written from both ${sources.get(out)} and ${source}`,
      );
    }
    sources.set(out, source);
  };
  for (const rel of listFiles(join(root, plan.sourceDir))) {
    const source = posix.join(plan.sourceDir, rel);
    if (buildable(rel, source)) add(rel, source);
  }
  for (const entry of [...plan.copy].sort()) {
    const rel = entry.slice(entry.indexOf('/api/') + '/api/'.length);
    const source = posix.join(MODULES, entry);
    if (buildable(rel, source)) add(rel, source);
  }
  return sources;
}

// Emits one tool's sources into the output map, then checks every specifier against what it emitted.
function emitTool(
  out: Map<string, Buffer>,
  root: string,
  plan: ToolPlan,
  biomeBin: string,
  biomeConfigDir: string,
): void {
  const files = new Map<string, { text: string; source: string }>();
  for (const [rel, source] of [...toolSources(root, plan)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const bytes = readFileSync(join(root, source));
    const text = source.endsWith('.mts')
      ? emitModule(bytes.toString('utf8'), source, biomeBin, biomeConfigDir, plan.copy)
      : null;
    files.set(rel, { text: text ?? '', source });
    out.set(posix.join(plan.assetsDir, rel), text === null ? bytes : Buffer.from(text));
  }
  checkSpecifiers(plan.tool, plan.assetsDir, files);
}

/** Every output file of the build: path relative to root -> bytes. Throws BuildError. */
export function planBuild(root: string, opts: BuildOptions = {}): Map<string, Buffer> {
  const biomeBin = opts.biomeBin ?? DEFAULT_BIOME;
  const biomeConfigDir = opts.biomeConfigDir ?? REPO;
  const plan = new Map<string, Buffer>();
  for (const tool of readTools(root)) emitTool(plan, root, tool, biomeBin, biomeConfigDir);
  return plan;
}

function existingOutputs(root: string): string[] {
  const out: string[] = [];
  for (const { assetsDir } of readTools(root)) {
    for (const rel of listFiles(join(root, assetsDir))) out.push(posix.join(assetsDir, rel));
  }
  return out.sort();
}

export function checkBuild(root: string, opts: BuildOptions = {}): Problem[] {
  const plan = planBuild(root, opts);
  const problems: Problem[] = [];
  for (const [path, bytes] of plan) {
    const abs = join(root, path);
    if (!existsSync(abs)) problems.push({ path, kind: 'missing' });
    else if (!readFileSync(abs).equals(bytes)) problems.push({ path, kind: 'differs' });
  }
  for (const path of existingOutputs(root)) if (!plan.has(path)) problems.push({ path, kind: 'stale' });
  return problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// Removes now-empty folders between dir and stop (exclusive).
function pruneEmpty(dir: string, stop: string): void {
  while (dir.startsWith(stop) && dir !== stop && existsSync(dir) && readdirSync(dir).length === 0) {
    rmdirSync(dir);
    dir = dirname(dir);
  }
}

/** Writes changed files, deletes stale ones, returns the paths it touched. */
export function writeBuild(root: string, opts: BuildOptions = {}): string[] {
  const touched: string[] = [];
  const plan = planBuild(root, opts);
  for (const [path, bytes] of plan) {
    const abs = join(root, path);
    if (existsSync(abs) && readFileSync(abs).equals(bytes)) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
    touched.push(path);
  }
  for (const path of existingOutputs(root)) {
    if (plan.has(path)) continue;
    const abs = join(root, path);
    rmSync(abs);
    pruneEmpty(dirname(abs), join(root, MODULES));
    touched.push(path);
  }
  return touched.sort();
}

export function main(argv: string[], root: string = REPO): number {
  const check = argv.includes('--check');
  const unknown = argv.filter((a) => a !== '--check');
  if (unknown.length > 0) {
    console.error(`build: unknown argument ${unknown[0]}. Usage: node scripts/build.mts [--check]`);
    return 2;
  }
  try {
    if (check) {
      const problems = checkBuild(root);
      for (const p of problems) console.log(`${p.kind} ${p.path}`);
      if (problems.length === 0) {
        console.log('build: up to date');
        return 0;
      }
      console.error(`build: ${problems.length} file(s) out of date; run pnpm run build`);
      return 1;
    }
    const touched = writeBuild(root);
    for (const path of touched) console.log(path);
    console.log(`build: ${touched.length} file(s) written or removed`);
    return 0;
  } catch (err) {
    if (!(err instanceof BuildError)) throw err;
    console.error(`build: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
