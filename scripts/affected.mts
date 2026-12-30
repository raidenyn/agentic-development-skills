// Maps a set of changed paths to the checks the verify command should run. Unit tests are
// selected by their relative imports; integration tests by the built assets they load, through the
// ASSETS.<tool> paths in the test source. Which source gives which built file under dist/skills/ comes
// from the build's own mapping (outputSources), worked out from the manifests and the source tree:
// nothing under dist/ is read, so a plan is the same whether dist/ is missing, stale or current.
// A change under modules/<m>/skills/<name>/ also selects modules/<m>/tests/unit/<name>.test.mts by
// name. A module or spec path also selects the boundary check; see selectsModulesCheck.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { DIST, outputSources, reachable } from './build.mts';
import { loadModules } from './modules/manifest.mts';
import type { ModuleSet } from './modules/manifest.types.mts';

export const VALIDATE: string[] = ['node', 'scripts/skills.mts', 'validate'];
export const BIOME = 'node_modules/.bin/biome';
// What the lint and format scripts of package.json cover, and the full lint of scripts/verify.mts.
// biome.json leaves files out below these paths; `linted` follows both.
export const LINT_PATHS: readonly string[] = [
  'modules',
  'scripts',
  'tests',
  'contracts',
  '.agents/hooked-rules',
  'README.md',
  'CLAUDE.md',
];
export const BUILD: string[] = ['node', 'scripts/build.mts'];
export const CONTRACT_CHECK: string[] = ['node', 'scripts/harness-contract.mts', 'check'];
export const TYPECHECK: string[] = ['pnpm', 'run', 'typecheck'];
export const MODULES_CHECK: string[] = ['node', 'scripts/modules.mts', 'check'];
export const POINTERS: string[] = ['node', '.agents/harness/rule-engine/cli.mjs', 'pointers', '--check'];
// The instruction-file lint; see isInstructionPath for the paths that select it.
export const LINT: string[] = ['node', '.agents/harness/instruction-files/cli.mjs', 'lint'];
export const INSTALL_CHECKS: string[][] = [
  ['node', '.agents/harness/hook-runtime/cli.mjs', 'check'],
  ['node', '.agents/harness/verify-gate/cli.mjs', 'check'],
  ['node', '.agents/harness/rule-engine/cli.mjs', 'check'],
  ['node', '.agents/harness/hooked-rules/cli.mjs', 'check'],
  ['node', '.agents/harness/conductor-guards/cli.mjs', 'check'],
  ['node', '.agents/harness/superspec-guards/cli.mjs', 'check'],
  ['node', '.agents/harness/instruction-files/cli.mjs', 'check'],
  ['node', '.agents/harness/commits/cli.mjs', 'check'],
];

export type Mode = 'edit' | 'full';

const NODE_WARN = '--disable-warning=ExperimentalWarning';
// Runs unit test files with the unit preload; see scripts/unit-tests.mts.
export const UNIT_RUNNER: string[] = ['node', 'scripts/unit-tests.mts'];
const PRELOAD_FILE = 'tests/support/unit-preload.mts';
const ISOLATE_HOME = './tests/support/isolate-home.mts';
const ISOLATE_HOME_FILE = 'tests/support/isolate-home.mts';
const BUILD_GUARDS = ['tests/integrations/build/no-tests-shipped.test.mts'];
const SHIPPED_RULES_TEST = 'tests/unit/shipped-rules.test.mts';
const HOOK_RUNTIME_LIB = 'modules/hook-runtime/src/hook-runtime/lib';
// Runtime module loads the static import scanner cannot see. Every module path built at run
// time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script)
// must be listed here.
const STATIC_EDGES: ReadonlyArray<readonly [string, readonly string[]]> = [
  [`${HOOK_RUNTIME_LIB}/supervisor.mts`, [`${HOOK_RUNTIME_LIB}/worker-entry.mts`]],
  [`${HOOK_RUNTIME_LIB}/send-start.mts`, ['modules/hook-runtime/src/hook-runtime/send.mts']],
  [
    'tests/support/source-tool.mts',
    ['modules/rule-engine/src/rule-engine/handler.mts', 'modules/verify-gate/src/verify-gate/handler.mts'],
  ],
];

/**
 * Every runtime edge of the repository. The wrapper loads the installed commits copy through
 * pathToFileURL, and the skills integration test's fixtures copy and run it; the build's mapping ties the
 * built file to modules/commits/src/commits/cli.mts, so both edges come from the commits tool plan.
 */
export function runtimeEdges(set: ModuleSet): ReadonlyArray<readonly [string, readonly string[]]> {
  const commits = builtCli(set, 'commits');
  const scanner = builtCli(set, 'skill-authoring');
  const edges: (readonly [string, readonly string[]])[] = [...STATIC_EDGES];
  if (commits.length > 0) edges.push(['scripts/skills/commit-msg.mts', commits]);
  if (scanner.length > 0) edges.push(['scripts/skills.mts', scanner]);
  const integration = [...commits, ...scanner];
  if (integration.length > 0) edges.push(['tests/integrations/scripts/skills.test.mts', integration]);
  return edges;
}

/** The built CLI of the module's tool of the same name, or nothing when there is no such tool. */
function builtCli(set: ModuleSet, name: string): string[] {
  const skill = set.modules.get(name)?.tools[name]?.skill;
  return skill === undefined ? [] : [`${DIST}/${skill}/assets/${name}/cli.mjs`];
}

interface Index {
  root: string;
  modules: ModuleSet;
  files: Set<string>;
  imports: Map<string, string[]>;
  assets: Map<string, string[]>;
  assetSource: Map<string, string>;
  sourceCopies: Map<string, string[]>;
  unitTests: string[];
  integrationTests: string[];
  /** The test files tests/gate-inventory.md names; empty without the file. */
  inventoryTests: Set<string>;
}

interface AssetRoots {
  roots: Map<string, string>;
  files: Map<string, string[]>;
  all: Set<string>;
}

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*|import\s*\(\s*)(['"])([^'"\n]+)\1/g;
const JOIN_ASSET = /join\(\s*ASSETS\.(\w+)\s*((?:,\s*'[^']*'\s*)+)\)/g;
const TEMPLATE_ASSET = /`\$\{ASSETS\.(\w+)\}\/([^`$]*)`/g;

const camel = (tool: string): string => tool.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const sort = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** Every file under a repo-relative directory, as repo-relative POSIX paths. */
function walk(root: string, rel: string): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = posix.join(dir, entry.name);
      if (entry.isDirectory()) visit(path);
      else out.push(path);
    }
  };
  if (existsSync(join(root, rel))) visit(rel);
  return out;
}

/** True when the match sits after a quote or a line comment on its source line. */
function insideStringOrComment(text: string, index: number): boolean {
  const start = text.lastIndexOf('\n', index) + 1;
  const line = text.slice(start, index);
  if (line.includes('//')) return true;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '\\') i += 1;
    else if (quote && char === quote) quote = null;
    else if (!quote && (char === "'" || char === '"' || char === '`')) quote = char;
  }
  return quote !== null;
}

/** Relative imports of one .mts or .mjs file, resolved to repo-relative paths. */
function importsOf(root: string, file: string): string[] {
  const text = readFileSync(join(root, file), 'utf8');
  const out: string[] = [];
  for (const match of text.matchAll(SPECIFIER)) {
    if (insideStringOrComment(text, match.index ?? 0)) continue;
    const spec = match[2];
    if (!spec.startsWith('.')) continue;
    const target = posix.normalize(posix.join(posix.dirname(file), spec));
    if (
      (target.endsWith('.mts') || target.endsWith('.mjs') || target.endsWith('.json')) &&
      existsSync(join(root, target))
    ) {
      out.push(target);
    }
  }
  return sort(out);
}

/** Every built file the build's mapping names, as the output path to its source. */
function readOutputs(root: string): Map<string, string> {
  try {
    return outputSources(root, { tolerant: true });
  } catch {
    // A tree the build rejects outright (a symlink in a skill, a skill name used twice): the build
    // fails on it, and the plan keeps the edges the source tree alone gives.
    return new Map();
  }
}

/** Tool asset roots and every built file under each, keyed by the ASSETS.<camel> name. */
function assetRoots(outputs: Map<string, string>): AssetRoots {
  const roots = new Map<string, string>();
  const files = new Map<string, string[]>();
  const all = new Set<string>();
  for (const file of [...outputs.keys()].filter(isAsset).sort()) {
    const dir = TOOL_ROOT.exec(file)![0].slice(0, -1);
    const key = camel(posix.basename(dir));
    roots.set(key, dir);
    files.set(key, [...(files.get(key) ?? []), file]);
    all.add(file);
  }
  return { roots, files, all };
}

function addCopy(sourceCopies: Map<string, string[]>, source: string | null, asset: string): void {
  if (!source) return;
  sourceCopies.set(source, [...(sourceCopies.get(source) ?? []), asset]);
}

/** Assets one test or helper loads through ASSETS.<tool>, with whole-tool refs expanded. */
function assetRefs(root: string, file: string, assets: AssetRoots): string[] {
  if (!file.endsWith('.mts')) return [];
  let rest = readFileSync(join(root, file), 'utf8');
  const found = new Set<string>();
  const whole = new Set<string>();
  const want = (key: string, segments: string[]): void => {
    const dir = assets.roots.get(key);
    if (!dir) return;
    const target = posix.normalize(posix.join(dir, ...segments));
    if (target.endsWith('/cli.mjs')) whole.add(key);
    else if (assets.all.has(target)) found.add(target);
  };
  rest = rest.replace(JOIN_ASSET, (_match: string, key: string, segments: string) => {
    want(
      key,
      [...segments.matchAll(/'([^']*)'/g)].map((part) => part[1] as string),
    );
    return '';
  });
  rest = rest.replace(TEMPLATE_ASSET, (_match: string, key: string, tail: string) => {
    want(key, tail.split('/').filter(Boolean));
    return '';
  });
  for (const key of assets.roots.keys()) {
    if (new RegExp(`\\bASSETS\\.${key}\\b`).test(rest)) whole.add(key);
  }
  for (const key of whole) for (const asset of assets.files.get(key) ?? []) found.add(asset);
  return sort(found);
}

interface SourceScan {
  mts: string[];
  files: Set<string>;
  imports: Map<string, string[]>;
}

function scanSources(root: string): SourceScan {
  const files = new Set<string>();
  const imports = new Map<string, string[]>();
  const mts = [...walk(root, 'modules'), ...walk(root, 'scripts'), ...walk(root, 'tests')].filter((file) =>
    file.endsWith('.mts'),
  );
  for (const file of mts) {
    files.add(file);
    imports.set(file, importsOf(root, file));
  }
  return { mts, files, imports };
}

/**
 * Adds the module loads that happen at run time, which the static scanner cannot see. A target holds
 * when it exists or when the build writes it, so an edge to a built file holds without a build.
 */
function addRuntimeEdges(root: string, set: ModuleSet, scan: SourceScan, outputs: Map<string, string>): void {
  for (const [from, targets] of runtimeEdges(set)) {
    if (!scan.files.has(from)) continue;
    const deps = scan.imports.get(from) ?? [];
    for (const target of targets) if (outputs.has(target) || existsSync(join(root, target))) deps.push(target);
    scan.imports.set(from, sort(deps));
  }
}

/** The built copies of each source: source path to the output paths written from it. */
function copiesBySource(outputs: Map<string, string>): Map<string, string[]> {
  const copies = new Map<string, string[]>();
  for (const [out, source] of outputs) copies.set(source, [...(copies.get(source) ?? []), out]);
  return copies;
}

/** A built file's imports: its source's imports, each mapped to the copy built into the same tool. */
function builtImports(file: string, source: string, scan: SourceScan, copies: Map<string, string[]>): string[] {
  const tool = TOOL_ROOT.exec(file)?.[0] ?? '';
  const deps = (scan.imports.get(source) ?? []).flatMap((dep) =>
    (copies.get(dep) ?? []).filter((copy) => copy.startsWith(tool)),
  );
  return sort(deps);
}

/** Adds the built assets, their imports, and the asset↔source edges to the index. */
function scanAssets(assets: AssetRoots, outputs: Map<string, string>, scan: SourceScan): Map<string, string> {
  const assetSource = new Map<string, string>();
  const copies = copiesBySource(outputs);
  for (const file of assets.all) {
    const source = outputs.get(file)!;
    scan.files.add(file);
    assetSource.set(file, source);
    if (file.endsWith('.mjs')) scan.imports.set(file, builtImports(file, source, scan, copies));
  }
  return assetSource;
}

// The unit and integration test roots, as the test:unit and test:integration scripts list them.
const UNIT_ROOT = /^(modules\/[^/]+\/(src|api|tests\/unit|tests\/support)\/|scripts\/|tests\/(support|unit)\/)/;
/** True for a path under tests/integrations/ or modules/<m>/tests/integration/. */
export const isIntegrationPath = (file: string): boolean =>
  file.startsWith('tests/integrations/') || /^modules\/[^/]+\/tests\/integration\//.test(file);

function readIndex(root: string): Index {
  const scan = scanSources(root);
  const outputs = readOutputs(root);
  const modules = loadModules(root);
  addRuntimeEdges(root, modules, scan, outputs);
  const assets = assetRoots(outputs);
  const assetSource = scanAssets(assets, outputs, scan);
  const sourceCopies = new Map<string, string[]>();
  for (const [asset, source] of assetSource) addCopy(sourceCopies, source, asset);
  const unitTests = scan.mts.filter((file) => file.endsWith('.test.mts') && UNIT_ROOT.test(file));
  const integrationTests = scan.mts.filter((file) => file.endsWith('.test.mts') && isIntegrationPath(file));
  const fileAssets = new Map(scan.mts.map((file) => [file, assetRefs(root, file, assets)]));
  return {
    root,
    modules,
    files: scan.files,
    imports: scan.imports,
    assets: fileAssets,
    assetSource,
    sourceCopies,
    unitTests,
    integrationTests,
    inventoryTests: inventoryTests(root),
  };
}

// The test of tests/gate-inventory.md reads the gates and the test files the inventory names, which the
// import graph cannot see. It is read here as text: the planner must load no package.
const INVENTORY = 'tests/gate-inventory.md';
const INVENTORY_TEST = 'scripts/gate-inventory.test.mts';
const INVENTORY_SIDES = /^(tests\/gate-inventory\.md$|\.agents\/(harness\.json$|hooked-rules\/|harness\/))/;

function inventoryTests(root: string): Set<string> {
  const path = join(root, INVENTORY);
  if (!existsSync(path)) return new Set();
  return new Set([...readFileSync(path, 'utf8').matchAll(/`([^`]+\.test\.mts)`/g)].map((match) => match[1]!));
}

/** Everything a test reaches through imports, loaded assets and generated source edges. */
function dependencyClosure(index: Index, test: string): Set<string> {
  const seen = new Set<string>();
  const stack = [test];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const dep of index.imports.get(file) ?? []) stack.push(dep);
    for (const asset of index.assets.get(file) ?? []) stack.push(asset);
    const source = index.assetSource.get(file);
    if (source) stack.push(source);
    for (const copy of index.sourceCopies.get(file) ?? []) stack.push(copy);
  }
  return seen;
}

function reverseMap(index: Index): Map<string, Set<string>> {
  const reverse = new Map<string, Set<string>>();
  for (const test of [...index.unitTests, ...index.integrationTests]) {
    for (const dep of dependencyClosure(index, test)) {
      const tests = reverse.get(dep) ?? new Set<string>();
      tests.add(test);
      reverse.set(dep, tests);
    }
  }
  return reverse;
}

/** Integration tests a changed script selects by name, not by an import the graph can see. */
function namedIntegration(index: Index, file: string): string[] {
  const match = /^scripts\/([^/]+)\.mts$/.exec(file);
  const named = match ? [`tests/integrations/scripts/${match[1]}.test.mts`] : [];
  const buildArea =
    file === 'scripts/build.mts'
      ? index.integrationTests.filter((test) => test.startsWith('tests/integrations/build/'))
      : [];
  return [...named, ...buildArea].filter((test) => index.files.has(test));
}

/** A skill's content test, named after the skill. */
function skillContentTest(index: Index, file: string): string[] {
  const match = /^modules\/([^/]+)\/skills\/([^/]+)\/(.+)$/.exec(file);
  if (!match) return [];
  const test = `modules/${match[1]}/tests/unit/${match[2]}.test.mts`;
  return index.files.has(test) ? [test] : [];
}

/** Every file that imports each file, for the scripts whose spawned tests are named after them. */
function importersMap(index: Index): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const [file, deps] of index.imports) {
    for (const dep of deps) {
      const importers = map.get(dep) ?? new Set<string>();
      importers.add(file);
      map.set(dep, importers);
    }
  }
  return map;
}

/** Scripts that reach `path` through imports; their named integration tests run with it. */
function scriptImporters(importers: Map<string, Set<string>>, path: string): string[] {
  const out = new Set<string>();
  const stack = [path];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    for (const importer of importers.get(file) ?? []) {
      if (out.has(importer)) continue;
      out.add(importer);
      stack.push(importer);
    }
  }
  return [...out].filter((file) => file.startsWith('scripts/') && file.endsWith('.mts') && !file.endsWith('.test.mts'));
}

function addTest(index: Index, unit: Set<string>, integration: Set<string>, test: string): void {
  if (index.unitTests.includes(test)) unit.add(test);
  else if (index.integrationTests.includes(test)) integration.add(test);
}

function addScriptTests(
  index: Index,
  importers: Map<string, Set<string>>,
  preload: Set<string>,
  path: string,
  unit: Set<string>,
  integration: Set<string>,
): void {
  for (const script of scriptImporters(importers, path)) {
    for (const test of namedIntegration(index, script)) addTest(index, unit, integration, test);
  }
  if (preload.has(path)) {
    for (const test of index.unitTests) addTest(index, unit, integration, test);
  }
}

/** Every test loads the isolation preload, so a change to it reruns every unit and integration test. */
function addIsolationTests(index: Index, path: string, unit: Set<string>, integration: Set<string>): void {
  if (path !== ISOLATE_HOME_FILE) return;
  for (const test of [...index.unitTests, ...index.integrationTests]) addTest(index, unit, integration, test);
}

// A module's tool source, its shared api/ code, its shipped rules, and its manifest, which lists the
// tools the build makes.
const isBuildSource = (file: string): boolean =>
  /^modules\/[^/]+\/(src|api|rules)\//.test(file) || /^modules\/[^/]+\/module\.json$/.test(file);
const isSkillPath = (file: string): boolean => /^modules\/[^/]+\/skills\//.test(file);
const isDist = (file: string): boolean => file.startsWith('dist/');
const isAsset = (file: string): boolean => /^dist\/skills\/[^/]+\/assets\//.test(file);
// The built tool folder a path sits in, with its trailing slash.
const TOOL_ROOT = /^dist\/skills\/[^/]+\/assets\/[^/]+\//;
const isRulePath = (file: string): boolean => /^modules\/[^/]+\/rules\//.test(file);
const buildInput = (file: string): boolean => isBuildSource(file) || isDist(file) || file === 'scripts/build.mts';

/**
 * True when a path can change what the boundary check finds: anything under modules/ and the specs
 * of openspec/specs/ or of an active (not archived) change.
 */
export function selectsModulesCheck(file: string): boolean {
  return (
    file.startsWith('modules/') ||
    file.startsWith('openspec/specs/') ||
    /^openspec\/changes\/(?!archive\/)[^/]+\/specs\//.test(file)
  );
}

function addBuildGuardTests(index: Index, path: string, unit: Set<string>, integration: Set<string>): void {
  const harness = path === '.agents/harness.json' || path.startsWith('.agents/harness/');
  if (!buildInput(path) && !harness) return;
  for (const test of BUILD_GUARDS) if (index.files.has(test)) addTest(index, unit, integration, test);
}

function addSelected(
  index: Index,
  reverse: Map<string, Set<string>>,
  importers: Map<string, Set<string>>,
  preload: Set<string>,
  path: string,
  unit: Set<string>,
  integration: Set<string>,
): void {
  for (const test of reverse.get(path) ?? []) addTest(index, unit, integration, test);
  for (const copy of index.sourceCopies.get(path) ?? []) {
    for (const test of reverse.get(copy) ?? []) addTest(index, unit, integration, test);
  }
  for (const test of namedIntegration(index, path)) addTest(index, unit, integration, test);
  for (const test of skillContentTest(index, path)) addTest(index, unit, integration, test);
  addScriptTests(index, importers, preload, path, unit, integration);
  addIsolationTests(index, path, unit, integration);
  addBuildGuardTests(index, path, unit, integration);
  if (index.unitTests.includes(path) || index.integrationTests.includes(path)) addTest(index, unit, integration, path);
}

interface Graph {
  index: Index;
  reverse: Map<string, Set<string>>;
  importers: Map<string, Set<string>>;
  preload: Set<string>;
  /** The built files each test loads; read on first use by testsLoading. */
  loads?: Map<string, Set<string>>;
}

// The unit runner and its reporter run every unit test, like the preload and what it imports.
const UNIT_RUNNER_FILES = ['scripts/unit-tests.mts', 'scripts/verify-reporter.mts'];

function unitRunnerFiles(index: Index): Set<string> {
  const files = index.files.has(PRELOAD_FILE) ? dependencyClosure(index, PRELOAD_FILE) : new Set<string>();
  for (const file of UNIT_RUNNER_FILES) if (index.files.has(file)) files.add(file);
  return files;
}

/** Every test that loads a built file under one of these tool folders (each ending in a slash). */
function testsLoading(graph: Graph, toolDirs: readonly string[]): string[] {
  graph.loads ??= loadedAssets(graph.index);
  const tests: string[] = [];
  for (const [test, files] of graph.loads) {
    if ([...files].some((file) => toolDirs.some((dir) => file.startsWith(dir)))) tests.push(test);
  }
  return sort(tests);
}

/**
 * The built files each test loads through ASSETS.<tool> or a run-time edge, itself or through a helper
 * it imports. Unlike the dependency closure it follows no source↔copy edge, so a test of one tool's
 * source does not count as loading another tool that copies the same file.
 */
function loadedAssets(index: Index): Map<string, Set<string>> {
  const loads = new Map<string, Set<string>>();
  for (const test of [...index.unitTests, ...index.integrationTests]) {
    const files = assetsLoadedBy(index, test);
    if (files.size > 0) loads.set(test, files);
  }
  return loads;
}

/** The built files one test loads, following its imports but no built file's own edges. */
function assetsLoadedBy(index: Index, test: string): Set<string> {
  const seen = new Set<string>();
  const files = new Set<string>();
  const stack = [test];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const asset of index.assets.get(file) ?? []) files.add(asset);
    const deps = index.imports.get(file) ?? [];
    for (const dep of deps.filter(isDist)) files.add(dep);
    stack.push(...deps.filter((dep) => !isDist(dep)));
  }
  return files;
}

/** The built folder of every tool of one module, from its manifest. */
function moduleToolDirs(set: ModuleSet, module: string): string[] {
  const tools = set.modules.get(module)?.tools ?? {};
  return Object.entries(tools).map(([tool, entry]) => `${DIST}/${entry.skill}/assets/${tool}/`);
}

/** The modules whose tools may hold a copy of a file of `module`'s api/: it and every module reaching it. */
function modulesReaching(set: ModuleSet, module: string): string[] {
  return [...set.modules.keys()].filter((name) => reachable(set, name).has(module));
}

/**
 * The tests a changed path that no longer exists selects, chosen without the manifests' `copy` lists:
 * under modules/<m>/src/, every test that loads a tool of <m>; under modules/<m>/api/, every test that
 * loads a tool of <m> or of a module reaching <m> through `uses`, directly or through others.
 * `testsOf` gives the tests that load any of the given built tool folders.
 */
export function orphanTests(
  root: string,
  path: string,
  set: ModuleSet,
  testsOf: (toolDirs: string[]) => string[],
): string[] {
  if (existsSync(join(root, path))) return [];
  const match = /^modules\/([^/]+)\/(src|api)\//.exec(path);
  if (!match) return [];
  const modules = match[2] === 'src' ? [match[1]!] : modulesReaching(set, match[1]!);
  return testsOf(modules.flatMap((module) => moduleToolDirs(set, module)));
}

// Whether the tool's tool.json has the `plugin` key, so that it ships its module's rules.
function isPluginTool(root: string, module: string, tool: string): boolean {
  try {
    return 'plugin' in JSON.parse(readFileSync(join(root, 'modules', module, 'src', tool, 'tool.json'), 'utf8'));
  } catch {
    return false;
  }
}

/** A shipped rule's tests: the shipped-rules unit test and every test that loads its module's plug-in tool. */
function ruleTests(graph: Graph, path: string): string[] {
  if (!isRulePath(path)) return [];
  const { root, modules } = graph.index;
  const module = path.split('/')[1]!;
  const tools = Object.entries(modules.modules.get(module)?.tools ?? {});
  const dirs = tools
    .filter(([tool]) => isPluginTool(root, module, tool))
    .map(([tool, entry]) => `${DIST}/${entry.skill}/assets/${tool}/`);
  const unit = graph.index.files.has(SHIPPED_RULES_TEST) ? [SHIPPED_RULES_TEST] : [];
  return [...unit, ...testsLoading(graph, dirs)];
}

/** The tests a deleted tool source or a shipped rule selects beyond the import graph. */
function toolTests(graph: Graph, path: string): string[] {
  const orphans = orphanTests(graph.index.root, path, graph.index.modules, (dirs) => testsLoading(graph, dirs));
  return [...orphans, ...ruleTests(graph, path)];
}

function readGraph(root: string): Graph {
  const index = readIndex(root);
  return {
    index,
    reverse: reverseMap(index),
    importers: importersMap(index),
    preload: unitRunnerFiles(index),
  };
}

// The board task contract test reads both sides as text, which the import graph cannot see.
const BOARD_TASKS_TEST = 'tests/unit/board-tasks.test.mts';
const BOARD_TASKS_SIDES =
  /^(contracts\/board-tasks\/|modules\/planning\/skills\/|modules\/execution\/skills\/(task-run|project-conductor)\/)/;

/** Adds the inventory test on a full run when a gate or a test the inventory names changed. */
function addInventoryTest(index: Index, path: string, mode: Mode, unit: Set<string>, integration: Set<string>): void {
  if (mode !== 'full') return;
  if (INVENTORY_SIDES.test(path) || index.inventoryTests.has(path)) addTest(index, unit, integration, INVENTORY_TEST);
}

function selectTests(graph: Graph, paths: string[], mode: Mode): { unit: string[]; integration: string[] } {
  const { index, reverse, importers, preload } = graph;
  const unit = new Set<string>();
  const integration = new Set<string>();
  for (const path of paths) {
    addSelected(index, reverse, importers, preload, path, unit, integration);
    for (const test of toolTests(graph, path)) addTest(index, unit, integration, test);
    if (BOARD_TASKS_SIDES.test(path)) addTest(index, unit, integration, BOARD_TASKS_TEST);
    if (POLICY_SIDES.test(path)) addTest(index, unit, integration, POLICY_TEST);
    addInventoryTest(index, path, mode, unit, integration);
  }
  return { unit: sort(unit), integration: sort(integration) };
}

// So does the test that compares this repository's decision policy with the rows the two skills ship.
const POLICY_TEST = 'tests/unit/decision-policy.test.mts';
const POLICY_SIDES =
  /^(openspec\/decision-policy\.md|modules\/(onboarding\/skills\/superspec-setup|execution\/skills\/project-conductor)\/references\/decision-policy)/;

const isRuleDoc = (file: string): boolean => /^\.agents\/hooked-rules\/[^/]+\.md$/.test(file);
// The contract folder stays unknown to isKnown, ahead of the generic Markdown rule, so that a
// full run falls back to every check.
const CONTRACT_DIR = 'contracts/harness-events/';
const isContractDir = (file: string): boolean => file.startsWith(CONTRACT_DIR);
const isPlainDoc = (file: string): boolean =>
  (file.endsWith('.md') && !isSkillPath(file) && file !== 'AGENTS.md' && !isRuleDoc(file)) ||
  file.startsWith('openspec/');
const isFixture = (file: string): boolean => /(^|\/)fixtures\//.test(file);
const isGlobal = (file: string): boolean =>
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|biome\.json|\.nvmrc|\.releaserc\.json)$/.test(file) ||
  /^tsconfig.*\.json$/.test(file) ||
  file.startsWith('.github/') ||
  file.startsWith('.githooks/') ||
  (file.startsWith('.claude-plugin/') && file !== '.claude-plugin/marketplace.json') ||
  isFixture(file);
const isKnown = (file: string): boolean =>
  !isContractDir(file) &&
  !file.endsWith('.py') &&
  (isPlainDoc(file) ||
    file === 'AGENTS.md' ||
    isRuleDoc(file) ||
    file === '.claude-plugin/marketplace.json' ||
    file.startsWith('.agents/') ||
    isDist(file) ||
    file.startsWith('modules/') ||
    file.startsWith('scripts/') ||
    file.startsWith('tests/'));

const CODE_ROOT = /^(modules|scripts|tests)\//;
// The fixture folders biome.json leaves out: those under a tests/ folder. isFixture is wider.
const isTestFixture = (file: string): boolean => /^(modules\/[^/]+\/)?tests\/(.*\/)?fixtures\//.test(file);
const isTemplate = (file: string): boolean => /^modules\/[^/]+\/skills\/[^/]+\/templates\//.test(file);
// The code and Markdown files under LINT_PATHS that biome.json does not leave out. Biome fails when it
// skips every path it is given, so a file it skips must not become its argument.
const linted = (file: string): boolean =>
  /\.(m[jt]s|md)$/.test(file) &&
  LINT_PATHS.some((path) => file === path || file.startsWith(`${path}/`)) &&
  !isTestFixture(file) &&
  !isTemplate(file);

// Every file the instruction-file lint reads with this repo's settings, so a change that can alter
// its result selects it. A later `legacy` pattern for another name, or a non-default `rules.dir`,
// must be added here.
const INSTRUCTION_NAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md']);
const INSTRUCTION_DIRS = ['.agents/harness/instruction-files/', '.agents/rules/', '.claude/'];
export function isInstructionPath(file: string): boolean {
  return (
    INSTRUCTION_NAMES.has(posix.basename(file)) ||
    file === '.agents/harness.json' ||
    INSTRUCTION_DIRS.some((dir) => file.startsWith(dir))
  );
}

function add(checks: string[][], argv: string[]): void {
  if (!checks.some((existing) => existing.join('\0') === argv.join('\0'))) checks.push(argv);
}

// The contract guard and the files whose tests prove it. The guard runs in full runs (turn end,
// ticked task), never on an edit; an edit under the contract folder runs the contract unit test.
const CONTRACT_TEST = 'tests/unit/harness-contract.test.mts';
const CONTRACT_FILES = [
  'scripts/harness-contract.mts',
  CONTRACT_TEST,
  'modules/verify-gate/tests/integration/contract.test.mts',
  'modules/hook-runtime/tests/integration/contract.test.mts',
  'modules/rule-engine/tests/integration/contract.test.mts',
];
const isContractFile = (file: string): boolean => CONTRACT_FILES.includes(file);
const isContractEdit = (file: string, mode: Mode): boolean => mode === 'edit' && isContractDir(file);

// Owns the two doc checks so staticChecks stays under the function complexity limit.
function addDocChecks(checks: string[][], paths: string[]): void {
  if (paths.some((file) => file === 'AGENTS.md' || isRuleDoc(file))) add(checks, POINTERS);
  if (paths.some(isInstructionPath)) add(checks, LINT);
}

// Biome on the changed files it covers; a deleted file is never its argument.
function addLint(checks: string[][], paths: string[], root: string): void {
  const lint = paths.filter(linted).filter((file) => existsSync(join(root, file)));
  if (lint.length > 0) add(checks, [BIOME, 'check', ...sort(lint)]);
}

// Validation, Biome, the boundary check, then the build, so a failing build still lets the checks
// that can pass run first.
function codeChecks(checks: string[][], paths: string[], mode: Mode, root: string): void {
  if (paths.some((file) => isSkillPath(file) || file === '.claude-plugin/marketplace.json')) add(checks, VALIDATE);
  addLint(checks, paths, root);
  if (paths.some(selectsModulesCheck)) add(checks, MODULES_CHECK);
  if (paths.some(buildInput)) add(checks, BUILD);
  if (mode === 'full' && paths.some((file) => file.endsWith('.mts') && CODE_ROOT.test(file))) add(checks, TYPECHECK);
}

function staticChecks(paths: string[], mode: Mode, root: string): string[][] {
  const checks: string[][] = [];
  codeChecks(checks, paths, mode, root);
  if (paths.some((file) => file === '.agents/harness.json' || file.startsWith('.agents/harness/'))) {
    for (const check of INSTALL_CHECKS) add(checks, check);
  }
  addDocChecks(checks, paths);
  const contractEdit = paths.some((file) => isContractEdit(file, mode));
  if (mode === 'full' && paths.some(isContractFile)) add(checks, CONTRACT_CHECK);
  if (contractEdit) add(checks, [...UNIT_RUNNER, CONTRACT_TEST]);
  return checks;
}

export function testChecks(tests: { unit: string[]; integration: string[] }): string[][] {
  const checks: string[][] = [];
  if (tests.unit.length > 0) add(checks, [...UNIT_RUNNER, ...tests.unit]);
  if (tests.integration.length > 0)
    add(checks, ['node', NODE_WARN, '--import', ISOLATE_HOME, '--test', ...tests.integration]);
  return checks;
}

export interface Planner {
  /** The checks for these changed paths; see planChecks. */
  plan(files: readonly string[], mode: Mode): string[][] | null;
  /** Every unit test and every integration test in the repo. */
  unitTests(): string[];
  integrationTests(): string[];
}

const normalize = (files: readonly string[]): string[] =>
  sort(files.map((file) => posix.normalize(file.replaceAll('\\', '/').replace(/^\.\//, ''))).filter(Boolean));

/**
 * An edit of a global path (a fixture included), which runs every check on a full run: the lint, for
 * a fixture biome.json does not leave out, and the boundary check, which a module path always selects.
 */
function globalEdit(paths: string[], root: string): string[][] {
  const checks: string[][] = [];
  addLint(checks, paths, root);
  if (paths.some(selectsModulesCheck)) add(checks, MODULES_CHECK);
  return checks;
}

/** The checks that do not depend on the import graph, or undefined when the graph is needed. */
function quickPlan(paths: string[], mode: Mode, root: string): string[][] | null | undefined {
  if (paths.length === 0) return mode === 'full' ? null : [];
  // Built files: the build writes them again from their sources, and nothing else reads them here.
  if (paths.every(isDist)) return [BUILD];
  if (paths.some(isGlobal)) return mode === 'full' ? null : globalEdit(paths, root);
  if (mode === 'full' && paths.some((file) => !isKnown(file))) return null;
  return undefined;
}

function graphPlan(graph: Graph, paths: string[], mode: Mode, root: string): string[][] {
  const tests = selectTests(graph, paths, mode);
  const editTests = mode === 'edit' && !paths.some((file) => graph.index.integrationTests.includes(file));
  const checks = staticChecks(paths, mode, root);
  for (const check of testChecks(editTests ? { unit: tests.unit, integration: [] } : tests)) add(checks, check);
  return checks;
}

/** A planner that reads the import graph once, on first use, and reuses it for every plan. */
export function createPlanner(root = process.cwd()): Planner {
  let graph: Graph | null = null;
  const load = (): Graph => {
    graph ??= readGraph(root);
    return graph;
  };
  return {
    plan(files, mode) {
      const paths = normalize(files);
      const quick = quickPlan(paths, mode, root);
      return quick === undefined ? graphPlan(load(), paths, mode, root) : quick;
    },
    unitTests: () => [...load().index.unitTests],
    integrationTests: () => [...load().index.integrationTests],
  };
}

/**
 * The checks for these changed paths. `null` means the caller must run the full check list; an
 * empty array means no check applies. In edit mode only unit tests run, so the edit stays quick.
 */
export function planChecks(files: readonly string[], mode: Mode, root = process.cwd()): string[][] | null {
  return createPlanner(root).plan(files, mode);
}

/** The edit checks for one file; an unknown or global file runs nothing, as before. */
export function editChecks(relPath: string, root = process.cwd()): string[][] {
  return planChecks([relPath], 'edit', root) ?? [];
}
