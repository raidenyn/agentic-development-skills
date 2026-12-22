// The one CLI of a plug-in tool (design D8): `install`, `update` and `check`, run from the skill's
// assets or from the installed copy, plus the plug-in's own commands. A plug-in adds no settings
// section and writes no host config; it only needs the rule engine to be there to deliver it.
import { basename, resolve } from 'node:path';
import { readHarnessConfig } from '../../../hook-runtime/api/lib/config.mts';
import { checkTool, installTool, readLock, requireNode24 } from '../../../hook-runtime/api/lib/install.mts';
import { isWorkTree, showToplevel } from '../../../hook-runtime/api/lib/state.mts';
import type { InstallMode } from '../../../hook-runtime/api/lib/install.mts';
import type { Io, PluginCliOptions } from './plugin-cli.types.mts';

const ENGINE = 'rule-engine';
const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const PARTS = 3;
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// A version must be a complete major.minor.patch number before anything is compared, so a partial or
// malformed entry can never satisfy a prerequisite.
function versionParts(version: unknown): number[] | null {
  const match = typeof version === 'string' ? VERSION_RE.exec(version) : null;
  return match === null ? null : match.slice(1, 1 + PARTS).map(Number);
}

/** Whether `version` is a complete version number that is `minimum` or newer. */
export function versionAtLeast(version: unknown, minimum: string): boolean {
  const a = versionParts(version);
  const b = versionParts(minimum);
  if (a === null || b === null) return false;
  for (let index = 0; index < PARTS; index += 1) {
    if (a[index] !== b[index]) return a[index]! > b[index]!;
  }
  return true;
}

// Why the engine cannot deliver this plug-in, or null.
function engineProblem(repoRoot: string, { tool, minEngine }: PluginCliOptions): string | null {
  const engine = readLock(repoRoot).tools[ENGINE];
  if (engine && versionAtLeast(engine.version, minEngine)) return null;
  const found = engine ? `${ENGINE} ${engine.version} is installed` : `${ENGINE} is not installed`;
  return `${tool} needs ${ENGINE} ${minEngine} or newer (${found}); install or update it first, with the harness-setup skill.`;
}

// Why the old settings still stand, or null.
function legacyProblem(repoRoot: string, { legacySection }: PluginCliOptions): string | null {
  if (legacySection === undefined) return null;
  const section = readHarnessConfig(repoRoot)[legacySection] as Record<string, unknown> | undefined;
  if (section?.rules === undefined && section?.stops === undefined) return null;
  return `.agents/harness.json: the "${legacySection}" section still has "rules" or "stops"; move them to "${ENGINE}" and remove the old section, as the harness-setup skill says.`;
}

function prerequisites(repoRoot: string, options: PluginCliOptions): string[] {
  return [engineProblem(repoRoot, options), legacyProblem(repoRoot, options)].filter((line) => line !== null);
}

function install(repoRoot: string, mode: InstallMode, options: PluginCliOptions, io: Io): number {
  const node = requireNode24();
  if (node) return io.fail([node]);
  if (!isWorkTree(repoRoot)) return io.fail([`${repoRoot} is not a git work tree`]);
  const problems = prerequisites(repoRoot, options);
  if (problems.length > 0) return io.fail(problems);
  const res = installTool({ sourceDir: options.toolDir, repoRoot, mode });
  return res.code === 0 ? io.ok(res.messages) : io.fail(res.messages);
}

function check(repoRoot: string, options: PluginCliOptions, io: Io): number {
  const issues = [...checkTool({ toolDir: options.toolDir, repoRoot }), ...prerequisites(repoRoot, options)];
  if (issues.length > 0) return io.fail(issues.map((issue) => `${options.tool}: ${issue}`));
  return io.ok([`${options.tool}: ok`]);
}

// From the copied folder (<repo>/.agents/harness/<tool>) the repo is three levels up; otherwise the
// git checkout around the working directory.
function defaultRepo(toolDir: string): string {
  const harness = resolve(toolDir, '..');
  if (basename(harness) === 'harness' && basename(resolve(harness, '..')) === '.agents')
    return resolve(harness, '..', '..');
  return showToplevel(process.cwd()) ?? process.cwd();
}

// `--repo DIR` taken out of the arguments, and the rest.
function splitRepo(args: string[]): { repo?: string; rest: string[] } {
  const at = args.indexOf('--repo');
  const value = args[at + 1];
  if (at < 0 || value === undefined) return { rest: args };
  return { repo: resolve(value), rest: [...args.slice(0, at), ...args.slice(at + 2)] };
}

function dispatch(command: string, rest: string[], repoRoot: string, options: PluginCliOptions, io: Io) {
  const own = Object.hasOwn(options.commands ?? {}, command) ? options.commands![command] : undefined;
  if (own !== undefined) return own(rest, repoRoot, io);
  if (rest.length > 0) return null;
  if (command === 'install' || command === 'update') return install(repoRoot, command, options, io);
  return command === 'check' ? check(repoRoot, options, io) : null;
}

/** Runs one command of a plug-in tool and returns the exit code; 2 is a usage error. */
export async function runPluginCli(
  argv: string[],
  options: PluginCliOptions,
  {
    out = (s: string) => process.stdout.write(s),
    err = (s: string) => process.stderr.write(s),
  }: { out?: (s: string) => unknown; err?: (s: string) => unknown } = {},
): Promise<number> {
  const io: Io = {
    out,
    ok: (lines) => {
      for (const line of lines) out(`${line}\n`);
      return 0;
    },
    fail: (lines) => {
      for (const line of lines) err(`${line}\n`);
      return 1;
    },
  };
  const [command = '', ...args] = argv;
  const { repo, rest } = splitRepo(args);
  try {
    const code = await dispatch(command, rest, repo ?? defaultRepo(options.toolDir), options, io);
    if (code !== null) return code;
  } catch (error) {
    return io.fail([`${options.tool}: ${errText(error)}`]);
  }
  const commands = ['install', 'update', 'check', ...Object.keys(options.commands ?? {})].join('|');
  err(`usage: node cli.mjs ${commands} [--repo DIR]\n`);
  return 2;
}
