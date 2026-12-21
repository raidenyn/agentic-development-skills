// Maps a set of changed paths to the checks the verify command should run. Unit tests are
// selected by their relative imports; integration tests by the built assets they load, read from
// the generated header in modules/*/skills/*/assets/ and from the ASSETS.<tool> paths in the test source.
// A change under modules/<m>/skills/<name>/ outside assets/ also selects modules/<m>/tests/unit/<name>.test.mts
// by name. A module, module map or spec path also selects the boundary check; see selectsModulesCheck.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

export const VALIDATE: string[] = ['node', 'scripts/skills.mts', 'validate'];
export const BIOME = 'node_modules/.bin/biome';
export const BUILD: string[] = ['node', 'scripts/build.mts'];
export const BUILD_CHECK: string[] = ['node', 'scripts/build.mts', '--check'];
export const CONTRACT_CHECK: string[] = ['node', 'scripts/harness-contract.mts', 'check'];
export const TYPECHECK: string[] = ['pnpm', 'run', 'typecheck'];
export const MODULES_CHECK: string[] = ['node', 'scripts/modules.mts', 'check'];
export const POINTERS: string[] = ['node', '.agents/harness/hooked-rules/cli.mjs', 'pointers', '--check'];
// The instruction-file lint; see isInstructionPath for the paths that select it.
export const LINT: string[] = ['node', '.agents/harness/instruction-files/cli.mjs', 'lint'];
export const INSTALL_CHECKS: string[][] = [
  ['node', '.agents/harness/hook-runtime/cli.mjs', 'check'],
  ['node', '.agents/harness/verify-gate/cli.mjs', 'check'],
  ['node', '.agents/harness/hooked-rules/cli.mjs', 'check'],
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
const BUILD_GUARDS = [
  'tests/integrations/build/no-tests-shipped.test.mts',
  'tests/integrations/build/vendored.test.mts',
];
const HOOK_RUNTIME_LIB = 'modules/hook-runtime/src/hook-runtime/lib';
const COMMITS_CLI = 'modules/commits/skills/agent-harness-commits/assets/commits/cli.mjs';
// Runtime module loads the static import scanner cannot see. Every module path built at run
// time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script)
// must be listed here.
const RUNTIME_EDGES: ReadonlyArray<readonly [string, readonly string[]]> = [
  [`${HOOK_RUNTIME_LIB}/supervisor.mts`, [`${HOOK_RUNTIME_LIB}/worker-entry.mts`]],
  [`${HOOK_RUNTIME_LIB}/send-start.mts`, ['modules/hook-runtime/src/hook-runtime/send.mts']],
  [
    'tests/support/source-tool.mts',
    ['modules/hooked-rules/src/hooked-rules/handler.mts', 'modules/verify-gate/src/verify-gate/handler.mts'],
  ],
  // The wrapper loads the installed commits copy through pathToFileURL, and the skills integration
  // test's fixtures copy and run it; the asset's generated header ties it to modules/commits/src/commits/cli.mts.
  ['scripts/skills/commit-msg.mts', [COMMITS_CLI]],
  ['tests/integrations/scripts/skills.test.mts', [COMMITS_CLI]],
];

interface Index {
  root: string;
  files: Set<string>;
  imports: Map<string, string[]>;
  assets: Map<string, string[]>;
  assetSource: Map<string, string>;
  sourceCopies: Map<string, string[]>;
  unitTests: string[];
  integrationTests: string[];
}

interface AssetRoots {
  roots: Map<string, string>;
  files: Map<string, string[]>;
  all: Set<string>;
}

const HEADER = /^\/\/ Generated from (modules\/[^ ]+) by scripts\/build\.mts\./;
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*|import\s*\(\s*)(['"])([^'"\n]+)\1/g;
const JOIN_ASSET = /join\(\s*ASSETS\.(\w+)\s*((?:,\s*'[^']*'\s*)+)\)/g;
const TEMPLATE_ASSET = /`\$\{ASSETS\.(\w+)\}\/([^`$]*)`/g;

const camel = (tool: string): string => tool.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const sort = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** Child directories of a repo-relative directory, as repo-relative POSIX paths. */
function childDirs(root: string, rel: string): string[] {
  const full = join(root, rel);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => posix.join(rel, entry.name))
    .sort();
}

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

/** Every modules/<m>/skills/<skill>/assets/<tool> folder. */
function toolAssetDirs(root: string): string[] {
  const skills = childDirs(root, 'modules').flatMap((module) => childDirs(root, posix.join(module, 'skills')));
  return skills.flatMap((skill) => childDirs(root, posix.join(skill, 'assets')));
}

/** Tool asset roots and every file under each, keyed by the ASSETS.<camel> name. */
function assetRoots(root: string): AssetRoots {
  const roots = new Map<string, string>();
  const files = new Map<string, string[]>();
  const all = new Set<string>();
  for (const dir of toolAssetDirs(root)) {
    const key = camel(posix.basename(dir));
    const toolFiles = walk(root, dir);
    roots.set(key, dir);
    files.set(key, toolFiles);
    for (const file of toolFiles) all.add(file);
  }
  return { roots, files, all };
}

/** The generated copy of a source, from the header the build writes. */
function headerSource(root: string, file: string): string | null {
  const first = readFileSync(join(root, file), 'utf8').split('\n', 1)[0] ?? '';
  return HEADER.exec(first)?.[1] ?? null;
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
  const mts = [...walk(root, 'modules'), ...walk(root, 'scripts'), ...walk(root, 'tests')].filter(
    (file) => file.endsWith('.mts') && !isAsset(file),
  );
  for (const file of mts) {
    files.add(file);
    imports.set(file, importsOf(root, file));
  }
  return { mts, files, imports };
}

/** Adds the module loads that happen at run time, which the static scanner cannot see. */
function addRuntimeEdges(root: string, scan: SourceScan): void {
  for (const [from, targets] of RUNTIME_EDGES) {
    if (!scan.files.has(from)) continue;
    const deps = scan.imports.get(from) ?? [];
    for (const target of targets) if (existsSync(join(root, target))) deps.push(target);
    scan.imports.set(from, sort(deps));
  }
}

function assetSourceOf(root: string, file: string, dir: string): string | null {
  if (file.endsWith('.mjs')) return headerSource(root, file);
  if (!file.endsWith('/tool.json')) return null;
  const source = `modules/${dir.split('/')[1]}/src/${posix.basename(dir)}/tool.json`;
  return existsSync(join(root, source)) ? source : null;
}

/** Adds the built assets, their imports, and the asset↔source edges to the index. */
function scanAssets(root: string, assets: AssetRoots, scan: SourceScan): Map<string, string> {
  const assetSource = new Map<string, string>();
  for (const files of assets.files.values()) for (const file of files) scan.files.add(file);
  for (const [tool, dir] of assets.roots) {
    for (const file of assets.files.get(tool) ?? []) {
      if (file.endsWith('.mjs')) scan.imports.set(file, importsOf(root, file));
      const source = assetSourceOf(root, file, dir);
      if (source) assetSource.set(file, source);
    }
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
  addRuntimeEdges(root, scan);
  const assets = assetRoots(root);
  const assetSource = scanAssets(root, assets, scan);
  const sourceCopies = new Map<string, string[]>();
  for (const [asset, source] of assetSource) addCopy(sourceCopies, source, asset);
  const unitTests = scan.mts.filter((file) => file.endsWith('.test.mts') && UNIT_ROOT.test(file));
  const integrationTests = scan.mts.filter((file) => file.endsWith('.test.mts') && isIntegrationPath(file));
  const fileAssets = new Map(scan.mts.map((file) => [file, assetRefs(root, file, assets)]));
  return {
    root,
    files: scan.files,
    imports: scan.imports,
    assets: fileAssets,
    assetSource,
    sourceCopies,
    unitTests,
    integrationTests,
  };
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

/** A skill's content test, named after the skill; its built assets are matched by the graph. */
function skillContentTest(index: Index, file: string): string[] {
  const match = /^modules\/([^/]+)\/skills\/([^/]+)\/(.+)$/.exec(file);
  if (!match || match[3].startsWith('assets/')) return [];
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

// A module's tool source, its shared api/ code, and its manifest, which lists the tools the build makes.
const isBuildSource = (file: string): boolean =>
  /^modules\/[^/]+\/(src|api)\//.test(file) || /^modules\/[^/]+\/module\.json$/.test(file);
const isSkillPath = (file: string): boolean => /^modules\/[^/]+\/skills\//.test(file);
const isAsset = (file: string): boolean => /^modules\/[^/]+\/skills\/[^/]+\/assets\//.test(file);
const buildInput = (file: string): boolean => isBuildSource(file) || isAsset(file) || file === 'scripts/build.mts';

/**
 * True when a path can change what the boundary check finds: anything under modules/, the module
 * map, and the specs of openspec/specs/ or of an active (not archived) change.
 */
export function selectsModulesCheck(file: string): boolean {
  return (
    file.startsWith('modules/') ||
    file === 'docs/modules.md' ||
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
}

// The unit runner and its reporter run every unit test, like the preload and what it imports.
const UNIT_RUNNER_FILES = ['scripts/unit-tests.mts', 'scripts/verify-reporter.mts'];

function unitRunnerFiles(index: Index): Set<string> {
  const files = index.files.has(PRELOAD_FILE) ? dependencyClosure(index, PRELOAD_FILE) : new Set<string>();
  for (const file of UNIT_RUNNER_FILES) if (index.files.has(file)) files.add(file);
  return files;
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

function selectTests(graph: Graph, paths: string[]): { unit: string[]; integration: string[] } {
  const { index, reverse, importers, preload } = graph;
  const unit = new Set<string>();
  const integration = new Set<string>();
  for (const path of paths) addSelected(index, reverse, importers, preload, path, unit, integration);
  return { unit: sort(unit), integration: sort(integration) };
}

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
    file.startsWith('modules/') ||
    file.startsWith('scripts/') ||
    file.startsWith('tests/'));

const CODE_ROOT = /^(modules|scripts|tests)\//;
// Biome skips modules/*/skills/ (generated assets included) and fixtures, as biome.json does.
const linted = (file: string): boolean =>
  /\.m[jt]s$/.test(file) && CODE_ROOT.test(file) && !file.includes('/fixtures/') && !isSkillPath(file);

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
];
const isContractFile = (file: string): boolean => CONTRACT_FILES.includes(file);
const isContractEdit = (file: string, mode: Mode): boolean => mode === 'edit' && isContractDir(file);

// Owns the two doc checks so staticChecks stays under the function complexity limit.
function addDocChecks(checks: string[][], paths: string[]): void {
  if (paths.some((file) => file === 'AGENTS.md' || isRuleDoc(file))) add(checks, POINTERS);
  if (paths.some(isInstructionPath)) add(checks, LINT);
}

// Validation, Biome, the boundary check, then the build: an edited generated asset fails the build
// check, and the command stops at the first failure, so the checks that can pass run first.
function codeChecks(checks: string[][], paths: string[], mode: Mode, root: string): void {
  if (paths.some((file) => isSkillPath(file) || file === '.claude-plugin/marketplace.json')) add(checks, VALIDATE);
  const lint = paths.filter(linted).filter((file) => existsSync(join(root, file)));
  if (lint.length > 0) add(checks, [BIOME, 'check', ...sort(lint)]);
  if (paths.some(selectsModulesCheck)) add(checks, MODULES_CHECK);
  if (paths.some(buildInput)) add(checks, mode === 'edit' && paths.some(isBuildSource) ? BUILD : BUILD_CHECK);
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

/** The checks that do not depend on the import graph, or undefined when the graph is needed. */
function quickPlan(paths: string[], mode: Mode): string[][] | null | undefined {
  if (paths.length === 0) return mode === 'full' ? null : [];
  // A global path (a fixture included) runs every check on a full run; an edit keeps only the
  // boundary check, which a module path selects whatever else it is.
  if (paths.some(isGlobal)) return mode === 'full' ? null : paths.some(selectsModulesCheck) ? [MODULES_CHECK] : [];
  if (mode === 'full' && paths.some((file) => !isKnown(file))) return null;
  return undefined;
}

function graphPlan(graph: Graph, paths: string[], mode: Mode, root: string): string[][] {
  const tests = selectTests(graph, paths);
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
      const quick = quickPlan(paths, mode);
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
