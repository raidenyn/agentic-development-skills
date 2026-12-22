// hooked-rules CLI (design D7 pointer block, D8 install/update/check).
//   node <skill>/assets/hooked-rules/cli.mjs install [--repo DIR]
//   node <skill>/assets/hooked-rules/cli.mjs update [--repo DIR]
//   node .agents/harness/hooked-rules/cli.mjs check [--repo DIR]
//   node .agents/harness/hooked-rules/cli.mjs pointers [--check] [--repo DIR]
//   node .agents/harness/hooked-rules/cli.mjs head-review [--pr X] [--ci] [--repo DIR]
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readHarnessConfig } from '../../../hook-runtime/api/lib/config.mts';
import {
  checkTool,
  ensureSection,
  installTool,
  readLock,
  requireNode24,
} from '../../../hook-runtime/api/lib/install.mts';
import { applyBlock, locateBlock, normalizeLineEndings, POINTER_HEADING, renderBlock } from './lib/pointers.mts';
import { execRunner } from './lib/exec-runner.mts';
import { checkHeadReview } from './lib/head-review.mts';
import { loadRules, ruleOptions, RULES_DIR, shippedNames } from './lib/rules.mts';
import { stopsConfig } from './lib/stops-config.mts';
import type { Io } from './cli.types.mts';
import { isWorkTree, showToplevel } from '../../../hook-runtime/api/lib/state.mts';
import type { InstallMode } from '../../../hook-runtime/api/lib/install.mts';
import type { RuleOptions } from './lib/rules.types.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = 'hooked-rules';
const RUNTIME = 'hook-runtime';
const MIN_RUNTIME = '0.8.0';
const USAGE = 'usage: node cli.mjs install|update|check|pointers [--check]|head-review [--pr X] [--ci] [--repo DIR]\n';
const RUNTIME_OLD = `${TOOL} needs ${RUNTIME} ${MIN_RUNTIME} or newer; update it first, with the harness-setup skill.`;
const NO_RUNTIME =
  'hook-runtime is not installed in this repo (no entry in .agents/harness/lock.json); install hook-runtime first, with the harness-setup skill.';
const AGENTS = 'AGENTS.md';
const FIX = 'run: node .agents/harness/hooked-rules/cli.mjs pointers';
// Decode AGENTS.md fatally so invalid bytes are refused instead of being replaced on a rewrite;
// ignoreBOM keeps a leading BOM so the untouched bytes round-trip.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// From the copied folder (<repo>/.agents/harness/hooked-rules) the repo is three levels up;
// otherwise the git checkout around the working directory.
function defaultRepo(): string {
  const harness = resolve(HERE, '..');
  if (basename(harness) === 'harness' && basename(resolve(harness, '..')) === '.agents')
    return resolve(harness, '..', '..');
  return showToplevel(process.cwd()) ?? process.cwd();
}

// A locked version must be a complete major.minor.patch number before anything is compared, so a
// partial or malformed entry can never satisfy the runtime prerequisite (MIN_RUNTIME).
const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const PARTS = 3;

function versionParts(version: unknown): number[] | null {
  if (typeof version !== 'string') return null;
  const match = VERSION_RE.exec(version);
  if (match === null) return null;
  return match.slice(1, 1 + PARTS).map((part) => Number(part));
}

function versionAtLeast(version: unknown, minimum: string): boolean {
  const a = versionParts(version);
  const b = versionParts(minimum);
  if (a === null || b === null) return false;
  for (let index = 0; index < PARTS; index += 1) {
    const x = a[index] as number;
    const y = b[index] as number;
    if (x !== y) return x > y;
  }
  return true;
}

// The config section checked against the rules this tool folder ships: `install` and `update` check
// it against the version they copy, `check` and `pointers` against the installed one.
function readConfig(section: unknown): ReturnType<typeof stopsConfig> {
  return stopsConfig(section, shippedNames(HERE));
}

// The loader options of the repository's config section; a broken or absent section switches nothing
// on and enables no shipped rule, as at runtime.
function configOptions(repoRoot: string): RuleOptions {
  return ruleOptions(readConfig(readHarnessConfig(repoRoot)[TOOL]), HERE);
}

// The rules folder must be a folder or absent; a regular file at its path is a repo error, not an
// empty rules set. An absent folder is created by install and is not an error for check.
function rulesDirError(repoRoot: string): string | null {
  try {
    if (!statSync(join(repoRoot, RULES_DIR)).isDirectory()) return `${RULES_DIR} is not a directory`;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return `${RULES_DIR} cannot be read: ${errText(err)}`;
  }
  return null;
}

// The issues of the enabled shipped rules in the merged set: `install` and `update` refuse them, and
// keep passing over an invalid repository rule file as before.
function shippedIssues(repoRoot: string, options: RuleOptions): string[] {
  return loadRules(repoRoot, options)
    .errors.filter((issue) => issue.shipped)
    .map((issue) => `${issue.path}: ${issue.message}`);
}

function install(repoRoot: string, mode: InstallMode, io: Io): number {
  const node = requireNode24();
  if (node) return io.fail([node]);
  if (!isWorkTree(repoRoot)) return io.fail([`${repoRoot} is not a git work tree`]);
  let config: Record<string, unknown> = {};
  try {
    const runtime = readLock(repoRoot).tools[RUNTIME];
    if (!runtime) return io.fail([NO_RUNTIME]);
    if (!versionAtLeast(runtime.version, MIN_RUNTIME)) return io.fail([RUNTIME_OLD]);
    config = readHarnessConfig(repoRoot);
  } catch (err) {
    return io.fail([errText(err)]);
  }
  const section = readConfig(config[TOOL]);
  if (section.errors.length) return io.fail(section.errors.map((e) => `.agents/harness.json: ${e}`));
  // Every refusal is decided before anything is written; the copies and the lock come last.
  const rulesFailure = rulesDirError(repoRoot);
  if (rulesFailure !== null) return io.fail([rulesFailure]);
  const shippedFailures = shippedIssues(repoRoot, ruleOptions(section, HERE));
  if (shippedFailures.length) return io.fail(shippedFailures);
  const res = installTool({ sourceDir: HERE, repoRoot, mode });
  if (res.code !== 0) return io.fail(res.messages);
  const messages = [...res.messages];
  if (ensureSection(repoRoot, TOOL, {})) messages.push(`added "${TOOL}": {} to .agents/harness.json`);
  const rulesDir = join(repoRoot, RULES_DIR);
  if (!existsSync(rulesDir)) {
    mkdirSync(rulesDir, { recursive: true });
    messages.push(`created ${RULES_DIR}/`);
  }
  return io.ok(messages);
}

function check(repoRoot: string, io: Io): number {
  const issues: string[] = [];
  let options: RuleOptions = {};
  try {
    issues.push(...checkTool({ toolDir: HERE, repoRoot }));
  } catch (err) {
    issues.push(errText(err));
  }
  try {
    const runtime = readLock(repoRoot).tools[RUNTIME];
    if (!runtime) issues.push(NO_RUNTIME);
    else if (!versionAtLeast(runtime.version, MIN_RUNTIME)) issues.push(RUNTIME_OLD);
  } catch (err) {
    issues.push(errText(err));
  }
  try {
    const config = readConfig(readHarnessConfig(repoRoot)[TOOL]);
    issues.push(...config.errors.map((e) => `.agents/harness.json: ${e}`));
    options = ruleOptions(config, HERE);
  } catch (err) {
    issues.push(errText(err));
  }
  try {
    for (const issue of loadRules(repoRoot, options).errors) issues.push(`${issue.path}: ${issue.message}`);
  } catch (err) {
    issues.push(errText(err));
  }
  if (issues.length) return io.fail(issues.map((issue) => `${TOOL}: ${issue}`));
  return io.ok([`${TOOL}: ok`]);
}

function pointers(repoRoot: string, checkOnly: boolean, io: Io): number {
  let options: RuleOptions;
  try {
    options = configOptions(repoRoot);
  } catch (err) {
    return io.fail([errText(err)]);
  }
  const { rules, errors } = loadRules(repoRoot, options);
  if (errors.length) {
    const lines = errors.map((issue) => `${issue.path}: ${issue.message}`);
    // A check must still name the fix, even when the rules themselves are invalid.
    if (checkOnly) lines.push(FIX);
    return io.fail(lines);
  }
  let block: string;
  try {
    block = renderBlock(rules);
  } catch (err) {
    return io.fail([errText(err)]);
  }
  const path = join(repoRoot, AGENTS);
  let current: string;
  try {
    current = utf8.decode(readFileSync(path));
  } catch (err) {
    const lines = [`${AGENTS} cannot be read: ${errText(err)}`];
    // An unreadable file has no block, so a check still names the fix.
    if (checkOnly) lines.push(FIX);
    return io.fail(lines);
  }
  if (checkOnly) {
    let location: ReturnType<typeof locateBlock>;
    try {
      location = locateBlock(current);
    } catch (err) {
      return io.fail([errText(err)]);
    }
    if (location === null) return io.fail([`${AGENTS} has no hooked-rules block; ${FIX}`]);
    if (!location.headingOk)
      return io.fail([
        `${AGENTS} lacks the \`${POINTER_HEADING}\` heading on the line before the hooked-rules block; ${FIX}`,
      ]);
    if (normalizeLineEndings(current.slice(location.begin, location.end)) !== block)
      return io.fail([`the hooked-rules block in ${AGENTS} is stale; ${FIX}`]);
    return io.ok([`${TOOL}: pointers ok`]);
  }
  let updated: string;
  try {
    updated = applyBlock(current, block);
  } catch (err) {
    return io.fail([errText(err)]);
  }
  if (updated !== current) writeFileSync(path, updated);
  return io.ok([`${TOOL}: pointers written`]);
}

type Parsed = { dir?: string; checkOnly: boolean; pr: string | null; ci: boolean } | { error: string };

// Which options each command takes, besides `--repo DIR`.
const FLAGS: Record<string, readonly string[]> = { pointers: ['--check'], 'head-review': ['--ci'] };

// The options of one command; an option the command does not take, or a value that is missing, is an error.
function parseArgs(command: string | undefined, rest: string[]): Parsed {
  const parsed: Extract<Parsed, { checkOnly: boolean }> = { checkOnly: false, pr: null, ci: false };
  const flags = FLAGS[command ?? ''] ?? [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    const value = rest[i + 1];
    if (arg === '--repo' && value !== undefined) parsed.dir = resolve(rest[++i] as string);
    else if (arg === '--pr' && command === 'head-review' && value !== undefined && !value.startsWith('-'))
      parsed.pr = rest[++i] as string;
    else if (flags.includes(arg)) {
      if (arg === '--check') parsed.checkOnly = true;
      else parsed.ci = true;
    } else return { error: `unknown argument ${arg}` };
  }
  return parsed;
}

const HEAD_REVIEW_MS = 60000;

// The head-review check of one PR (the current branch's when `pr` is null); `gh` reads GH_REPO itself.
async function headReview(repoRoot: string, pr: string | null, ci: boolean, io: Io): Promise<number> {
  const result = await checkHeadReview({
    selector: pr,
    ghRepo: null,
    runner: execRunner(repoRoot),
    deadline: Date.now() + HEAD_REVIEW_MS,
    ciDraftPass: ci,
  });
  if (!result.ok) return io.fail([result.text]);
  return io.ok(result.notice === undefined ? [] : [result.notice]);
}

// main(argv, {out, err}) -> exit code
export async function main(
  argv: string[],
  {
    out = (s: string) => process.stdout.write(s),
    err = (s: string) => process.stderr.write(s),
  }: { out?: (s: string) => unknown; err?: (s: string) => unknown } = {},
): Promise<number> {
  const io: Io = {
    out,
    ok: (lines) => {
      for (const l of lines) out(`${l}\n`);
      return 0;
    },
    fail: (lines) => {
      for (const l of lines) err(`${l}\n`);
      return 1;
    },
  };
  const [command, ...rest] = argv;
  const parsed = parseArgs(command, rest);
  if ('error' in parsed) return io.fail([parsed.error, USAGE.trim()]);
  const { checkOnly } = parsed;
  const repoRoot = parsed.dir ?? defaultRepo();
  switch (command) {
    case 'install':
    case 'update':
      return install(repoRoot, command, io);
    case 'check':
      return check(repoRoot, io);
    case 'pointers':
      return pointers(repoRoot, checkOnly, io);
    case 'head-review':
      return headReview(repoRoot, parsed.pr, parsed.ci, io);
    default:
      err(USAGE);
      return 2;
  }
}

const isScript = (() => {
  try {
    return process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isScript) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      process.stderr.write(`${TOOL}: ${errText(e)}\n`);
      process.exitCode = 1;
    },
  );
}
