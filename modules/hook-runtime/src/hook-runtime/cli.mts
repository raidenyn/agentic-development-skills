// hook-runtime CLI (design D6 install/update/check, D3 environment requirements report).
//   node <skill>/assets/hook-runtime/cli.mjs install [--repo DIR]
//   node <skill>/assets/hook-runtime/cli.mjs update [--repo DIR]
//   node .agents/harness/hook-runtime/cli.mjs check [--repo DIR]
//   node .agents/harness/hook-runtime/cli.mjs capabilities [--repo DIR]
import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ADAPTER as CLAUDE_ADAPTER, CLAUDE_EVENTS } from './lib/claude-adapter.mts';
import { ADAPTER as CODEX_ADAPTER, CODEX_EVENTS } from './lib/codex-adapter.mts';
import { ADAPTER as OPENCODE_ADAPTER } from './lib/opencode-adapter.mts';
import { requirementReport } from './lib/requirements.mts';
import { loadSection } from '../../api/lib/config.mts';
import {
  checkTool,
  claudeTimeoutIssues,
  codexTimeoutIssues,
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_OPENCODE_PLUGIN,
  ensureSection,
  installHookRuntime,
  requireNode24,
} from '../../api/lib/install.mts';
import { EVENTS } from './lib/runtime.mts';
import { BUILD_FILES_PROBLEM, buildFilesProblem } from './lib/versions.mts';
import { isWorkTree, showToplevel } from '../../api/lib/state.mts';
import type { HarnessEvent } from '../../api/lib/handler.types.mts';
import type { InstallMode } from '../../api/lib/install.mts';

interface Io {
  out: (s: string) => unknown;
  ok: (lines: string[]) => number;
  fail: (lines: string[]) => number;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = 'hook-runtime';
export const OWN_KEYS = Object.freeze(['deadlines', 'buildFiles']);
const USAGE = 'usage: node cli.mjs install|update|check|capabilities [--repo DIR]\n';

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// From the copied folder (<repo>/.agents/harness/hook-runtime) the repo is three levels up;
// otherwise the git checkout around the working directory.
function defaultRepo(): string {
  const harness = resolve(HERE, '..');
  if (basename(harness) === 'harness' && basename(resolve(harness, '..')) === '.agents')
    return resolve(harness, '..', '..');
  return showToplevel(process.cwd()) ?? process.cwd();
}

// Deadlines name a known event and a positive number of milliseconds each.
function deadlineErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isObject(value)) return [`"${TOOL}.deadlines" must be an object of event: milliseconds`];
  const errors: string[] = [];
  for (const [event, ms] of Object.entries(value)) {
    if (!EVENTS.includes(event as HarnessEvent))
      errors.push(`unknown event "${event}" in "${TOOL}.deadlines" (allowed: ${EVENTS.join(', ')})`);
    else if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0)
      errors.push(`"${TOOL}.deadlines.${event}" must be a positive number of milliseconds`);
  }
  return errors;
}

// A listed path that exists must still resolve inside the real repository, so a symlink out is an error.
function existingAncestor(target: string): string {
  let path = target;
  while (!existsSync(path)) {
    const parent = dirname(path);
    if (parent === path) break;
    path = parent;
  }
  return path;
}

const inside = (root: string, real: string): boolean => real === root || real.startsWith(`${root}${sep}`);

// A dangling symlink is not a missing leaf: its target is checked even when it does not exist, because
// reading the link would reach it. The parent is resolved first, so a relative link below a symlinked
// folder is judged from that folder's real location.
function linkEscapes(root: string, target: string, link: string): boolean {
  let base: string;
  try {
    base = realpathSync(dirname(target));
  } catch {
    return true;
  }
  const resolved = resolve(base, link);
  let real = resolved;
  try {
    real = realpathSync(resolved);
  } catch {
    // The link target is missing: its deepest existing ancestor decides where a read would land
    // (`link -> hop/missing` still escapes when `hop` resolves outside the repository).
    try {
      real = realpathSync(existingAncestor(resolved));
    } catch {
      return true;
    }
  }
  return !inside(root, real);
}

// A missing leaf is judged by the deepest ancestor that exists: `link/missing` still escapes when `link`
// resolves to a folder outside the repository. An existing symlink is judged by its own target.
function buildFilesEscapes(root: string, rel: string): boolean {
  const target = resolve(root, rel);
  let stats: Stats | undefined;
  try {
    stats = lstatSync(target);
  } catch {
    stats = undefined;
  }
  if (stats?.isSymbolicLink()) {
    try {
      return linkEscapes(root, target, readlinkSync(target));
    } catch {
      return true;
    }
  }
  try {
    // A path that cannot be resolved is not a safe one.
    return !inside(root, realpathSync(existingAncestor(target)));
  } catch {
    return true;
  }
}

function buildFilesErrors(repoRoot: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (buildFilesProblem(value) !== null) return [BUILD_FILES_PROBLEM];
  const root = realpathSync(repoRoot);
  return (value as string[]).some((rel) => buildFilesEscapes(root, rel)) ? [BUILD_FILES_PROBLEM] : [];
}

// Errors in the own section of .agents/harness.json; other tools' keys are ignored. Throws on an
// unreadable or invalid file.
export function sectionErrors(repoRoot: string): string[] {
  const { section, errors } = loadSection<{ deadlines?: unknown; buildFiles?: unknown }>(repoRoot, TOOL, {
    keys: [...OWN_KEYS],
  });
  errors.push(...deadlineErrors(section.deadlines), ...buildFilesErrors(repoRoot, section.buildFiles));
  return errors;
}

// What a changed host config asks of the user.
function hostNotes(messages: string[]): string[] {
  const notes: string[] = [];
  // A running session keeps the hook snapshot it started with, so a rewritten timeout needs a restart.
  if (messages.some((m) => /^updated \d+ hook timeouts in .*settings\.json$/.test(m)))
    notes.push('restart Claude Code sessions, or review the hooks in /hooks, so the new timeouts apply');
  if (messages.some((m) => /^(added|updated) \d+ hook .* (?:in|to) .*[\\/]\.codex[\\/]hooks\.json$/.test(m)))
    notes.push(
      'Codex skips new and changed hooks until you trust them: open Codex in this repository and review .codex/hooks.json in /hooks',
    );
  return notes;
}

function install(repoRoot: string, mode: InstallMode, io: Io): number {
  const node = requireNode24();
  if (node) return io.fail([node]);
  if (!isWorkTree(repoRoot)) return io.fail([`${repoRoot} is not a git work tree`]);
  let errors: string[];
  try {
    errors = sectionErrors(repoRoot);
  } catch (err) {
    return io.fail([errText(err)]);
  }
  if (errors.length) return io.fail(errors.map((e) => `.agents/harness.json: ${e}`));
  // Every refusal is decided before anything is written; the copies and the lock come last.
  const res = installHookRuntime({
    sourceDir: HERE,
    repoRoot,
    mode,
    events: CLAUDE_EVENTS,
    command: DEFAULT_CLAUDE_COMMAND,
    pluginPath: DEFAULT_OPENCODE_PLUGIN,
    codexEvents: CODEX_EVENTS,
    codexCommand: DEFAULT_CODEX_COMMAND,
  });
  if (res.code !== 0) return io.fail(res.messages);
  const messages = [...res.messages];
  if (ensureSection(repoRoot, TOOL, {})) messages.push(`added "${TOOL}" to .agents/harness.json`);
  messages.push(...hostNotes(res.messages));
  return io.ok(messages);
}

function hostIssues(repoRoot: string): string[] {
  const checks = [
    () => claudeTimeoutIssues(repoRoot, DEFAULT_CLAUDE_COMMAND, CLAUDE_EVENTS),
    () => codexTimeoutIssues(repoRoot, DEFAULT_CODEX_COMMAND, CODEX_EVENTS),
  ];
  return checks.flatMap((check) => {
    try {
      return check();
    } catch (err) {
      return [errText(err)];
    }
  });
}

function check(repoRoot: string, io: Io): number {
  let issues: string[];
  try {
    issues = checkTool({ toolDir: HERE, repoRoot });
  } catch (err) {
    issues = [errText(err)];
  }
  try {
    issues.push(...sectionErrors(repoRoot).map((e) => `.agents/harness.json: ${e}`));
  } catch (err) {
    issues.push(errText(err));
  }
  issues.push(...hostIssues(repoRoot));
  if (issues.length) return io.fail(issues.map((i) => `${TOOL}: ${i}`));
  return io.ok([`${TOOL}: ok`]);
}

// The environment requirements and which each adapter meets. It starts no handler worker.
function capabilities(io: Io): number {
  io.out(requirementReport([CLAUDE_ADAPTER, OPENCODE_ADAPTER, CODEX_ADAPTER]));
  return 0;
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
  let repo: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--repo' && rest[i + 1] !== undefined) repo = resolve(rest[++i] as string);
    else return io.fail([`unknown argument ${rest[i]}`, USAGE.trim()]);
  }
  const repoRoot = repo ?? defaultRepo();
  switch (command) {
    case 'install':
    case 'update':
      return install(repoRoot, command, io);
    case 'check':
      return check(repoRoot, io);
    case 'capabilities':
      return capabilities(io);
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
