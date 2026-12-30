import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { readHarnessConfig } from './config.mts';
import type { LockEntry, LockFile, ToolMeta } from './lock.types.mts';
import { ensureTelemetrySettings } from '../../../telemetry/api/lib/telemetry.mts';

export type InstallMode = 'install' | 'update';
export interface InstallResult {
  code: number;
  messages: string[];
  changed: boolean;
}
interface ToolPlan extends InstallResult {
  apply(): void;
}
interface WritePlan {
  code: number;
  messages: string[];
  write: (() => void) | null;
}
export type HookEvents = Record<
  string, // host event name
  number // hook timeout in seconds
>;

export const DEFAULT_CLAUDE_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"';
export const DEFAULT_OPENCODE_PLUGIN = './.agents/harness/hook-runtime/opencode';
// Codex names no project folder, so the command asks git. It runs the checkout's own copy, also in a
// linked worktree, and does nothing in one without it. The text stays fixed, so it keeps its trust.
const CODEX_ENTRY = '"$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs"';
export const DEFAULT_CODEX_COMMAND = `test ! -f ${CODEX_ENTRY} || node ${CODEX_ENTRY}`;

const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const RESTORE =
  'Restore the file with `git checkout -- .agents/harness/<tool>/<file>`, or delete the tool folder and its lock entry to reinstall.';
const NO_LOCK =
  'Delete the folder to reinstall, or restore the lock entry (`git checkout -- .agents/harness/lock.json`).';

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function listToolFiles(toolDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const rel = prefix ? posix.join(prefix, entry.name) : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else if (entry.isFile()) out.push(rel);
    }
  };
  if (existsSync(toolDir)) walk(toolDir, '');
  return out.sort();
}

const lockPath = (repoRoot: string) => join(repoRoot, '.agents', 'harness', 'lock.json');

export function readLock(repoRoot: string): LockFile {
  let text: string;
  try {
    text = readFileSync(lockPath(repoRoot), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, tools: {} };
    throw new Error(`cannot read ${lockPath(repoRoot)}: ${(err as Error).message}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(`${lockPath(repoRoot)} is not valid JSON: ${(err as Error).message}`);
  }
  if (!isObject(value) || !isObject(value.tools)) throw new Error(`${lockPath(repoRoot)} is not a valid lock file`);
  return { version: 1, ...value, tools: value.tools };
}

const sortKeys = <T,>(o: Record<string, T>): Record<string, T> =>
  Object.fromEntries(
    Object.keys(o)
      .sort()
      .map((k) => [k, o[k]]),
  );

function lockText(lock: LockFile): string {
  const tools: Record<string, LockEntry> = {};
  for (const name of Object.keys(lock.tools).sort()) {
    const t = lock.tools[name] as LockEntry;
    tools[name] = { version: t.version, files: sortKeys(t.files) };
  }
  return `${JSON.stringify({ version: lock.version ?? 1, tools }, null, 2)}\n`;
}

function writeFileAtomic(file: string, data: string | Buffer): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export function writeLock(repoRoot: string, lock: LockFile): void {
  writeFileAtomic(lockPath(repoRoot), lockText(lock));
}

export function requireNode24(version: string = process.versions.node): string | null {
  const major = Number(version.split('.')[0]);
  return major >= 24 ? null : `Node 24 or newer is required (found ${version})`;
}

function planTool({ sourceDir, repoRoot, mode }: { sourceDir: string; repoRoot: string; mode: InstallMode }): ToolPlan {
  const meta: ToolMeta = JSON.parse(readFileSync(join(sourceDir, 'tool.json'), 'utf8'));
  const { name, version } = meta;
  const dest = join(repoRoot, '.agents', 'harness', name);
  const refuse = (...messages: string[]): ToolPlan => ({ code: 1, messages, changed: false, apply() {} });
  let lock: LockFile;
  try {
    lock = readLock(repoRoot);
  } catch (err) {
    return refuse((err as Error).message);
  }
  const entry = lock.tools[name];
  const sourceFiles = listToolFiles(sourceDir);
  const sourceHashes = Object.fromEntries(sourceFiles.map((f) => [f, sha256File(join(sourceDir, f))]));
  const present = listToolFiles(dest);
  if (!entry) {
    if (present.length) {
      return refuse(`${name}: ${posix.join('.agents/harness', name)} exists but has no lock entry. ${NO_LOCK}`);
    }
  } else {
    const problems = checkAgainst(dest, entry.files, present);
    if (problems.length) {
      return refuse(...problems.map((p) => `${name}: ${p}`), RESTORE.replace('<tool>', name));
    }
    if (entry.version !== version && mode !== 'update') {
      return refuse(`${name} ${entry.version} is installed; use update to install ${version}.`);
    }
    const same =
      entry.version === version && JSON.stringify(sortKeys(entry.files)) === JSON.stringify(sortKeys(sourceHashes));
    if (same) return { code: 0, messages: [`${name} ${version} is up to date.`], changed: false, apply() {} };
  }
  return {
    code: 0,
    messages: [`${name} ${version} ${entry ? 'updated' : 'installed'}.`],
    changed: true,
    apply() {
      for (const f of sourceFiles) writeFileAtomic(join(dest, f), readFileSync(join(sourceDir, f)));
      for (const f of present) if (!(f in sourceHashes)) rmSync(join(dest, f), { force: true });
      lock.tools[name] = { version, files: sourceHashes };
      writeLock(repoRoot, lock);
    },
  };
}

function checkAgainst(dest: string, lockFiles: Record<string, string>, present: string[]): string[] {
  const problems: string[] = [];
  for (const [rel, hash] of Object.entries(lockFiles)) {
    const file = join(dest, rel);
    if (!existsSync(file)) problems.push(`missing file ${rel}`);
    else if (sha256File(file) !== hash) problems.push(`${rel} differs from the lock (edited copy)`);
  }
  for (const rel of present) if (!(rel in lockFiles)) problems.push(`extra file ${rel} is not in the lock`);
  return problems;
}

// A successful install or update gives every machine a settings file to point at a receiver, so a
// later session can send harness events without any further setup. A missing folder is reported
// but never fails the install.
function noteTelemetrySettings(messages: string[]): void {
  const note = ensureTelemetrySettings();
  if (note) messages.push(note);
}

export function installTool({
  sourceDir,
  repoRoot,
  mode = 'install',
}: {
  sourceDir: string;
  repoRoot: string;
  mode?: InstallMode;
}): InstallResult {
  const plan = planTool({ sourceDir, repoRoot, mode });
  const messages = [...plan.messages];
  if (plan.code === 0) {
    plan.apply();
    noteTelemetrySettings(messages);
  }
  return { code: plan.code, messages, changed: plan.changed };
}

export function checkTool({ toolDir, repoRoot }: { toolDir: string; repoRoot: string }): string[] {
  const meta: ToolMeta = JSON.parse(readFileSync(join(toolDir, 'tool.json'), 'utf8'));
  let lock: LockFile;
  try {
    lock = readLock(repoRoot);
  } catch (err) {
    return [(err as Error).message];
  }
  const entry = lock.tools[meta.name];
  if (!entry) return [`no lock entry for ${meta.name}`];
  return checkAgainst(toolDir, entry.files, listToolFiles(toolDir));
}

function sectionPlan(repoRoot: string, tool: string, stub: unknown): (() => void) | null {
  const config = readHarnessConfig(repoRoot);
  if (config[tool] !== undefined) return null;
  return () =>
    writeFileAtomic(
      join(repoRoot, '.agents', 'harness.json'),
      `${JSON.stringify({ ...config, [tool]: stub }, null, 2)}\n`,
    );
}

export function ensureSection(repoRoot: string, tool: string, stub: unknown): boolean {
  const write = sectionPlan(repoRoot, tool, stub);
  if (!write) return false;
  write();
  return true;
}

function readJsonFile(file: string): { exists: boolean; value?: unknown; error?: string } {
  if (!existsSync(file)) return { exists: false, value: null };
  const text = readFileSync(file, 'utf8');
  try {
    return { exists: true, value: JSON.parse(text) };
  } catch (err) {
    return { exists: true, error: (err as Error).message };
  }
}

const entryFor = (command: string, timeout: number) => ({ hooks: [{ type: 'command', command, timeout }] });

// One event's list with the runtime's own hook added or its timeout corrected. That hook keeps its
// position and every other property.
function mergeEvent(
  list: unknown[],
  command: string,
  timeout: number,
): { next: unknown[]; added: number; updated: number } {
  let has = false;
  let updated = 0;
  const hook = (h: unknown) => {
    if (!isObject(h) || h.command !== command) return h;
    has = true;
    if (h.timeout === timeout) return h;
    updated++;
    return { ...h, timeout };
  };
  const next = list.map((entry) => {
    if (!isObject(entry) || !Array.isArray(entry.hooks)) return entry;
    const before = updated;
    const inner = entry.hooks.map(hook);
    return updated === before ? entry : { ...entry, hooks: inner };
  });
  if (!has) next.push(entryFor(command, timeout));
  return { next, added: has ? 0 : 1, updated };
}

type MergedEvents = { changed: [string, unknown[]][]; added: number; updated: number } | { error: string };

function mergeEvents(hooks: Record<string, unknown>, command: string, events: HookEvents): MergedEvents {
  const merged = { changed: [] as [string, unknown[]][], added: 0, updated: 0 };
  for (const [event, timeout] of Object.entries(events)) {
    const list = hooks[event] ?? [];
    if (!Array.isArray(list)) return { error: `"hooks.${event}" is not an array` };
    const result = mergeEvent(list, command, timeout);
    merged.added += result.added;
    merged.updated += result.updated;
    if (result.added || result.updated) merged.changed.push([event, result.next]);
  }
  return merged;
}

// Claude Code's `.claude/settings.json` and Codex's `.codex/hooks.json` share this shape.
function planHookFile({ file, command, events }: { file: string; command: string; events: HookEvents }): WritePlan {
  const byHand = () =>
    Object.entries(events)
      .map(([ev, t]) => `  ${ev}: ${JSON.stringify(entryFor(command, t))}`)
      .join('\n');
  const refuse = (why: string): WritePlan => ({
    code: 1,
    messages: [`${file}: ${why}. Add these entries under "hooks" by hand:\n${byHand()}`],
    write: null,
  });
  const read = readJsonFile(file);
  if (read.error) return refuse(`not plain JSON (comments would be lost): ${read.error}`);
  const settings = read.exists ? read.value : {};
  if (!isObject(settings)) return refuse('must contain a JSON object');
  if (settings.hooks !== undefined && !isObject(settings.hooks)) return refuse('"hooks" is not an object');
  const hooks: Record<string, unknown> = settings.hooks ?? {};
  const merged = mergeEvents(hooks, command, events);
  if ('error' in merged) return refuse(merged.error);
  const { changed, added, updated } = merged;
  if (!changed.length) return { code: 0, messages: [], write: null };
  const next = { ...settings, hooks: { ...hooks, ...Object.fromEntries(changed) } };
  const messages: string[] = [];
  if (added) messages.push(`added ${added} hook entries to ${file}`);
  if (updated) messages.push(`updated ${updated} hook timeouts in ${file}`);
  return { code: 0, messages, write: () => writeFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`) };
}

const planClaude = (repoRoot: string, command: string, events: HookEvents): WritePlan =>
  planHookFile({ file: join(repoRoot, '.claude', 'settings.json'), command, events });
const planCodex = (repoRoot: string, command: string, events: HookEvents): WritePlan =>
  planHookFile({ file: join(repoRoot, '.codex', 'hooks.json'), command, events });

const TIMEOUT_FIX = 'run node .agents/harness/hook-runtime/cli.mjs update';

function ownHooks(list: unknown, command: string): Record<string, any>[] {
  const own: Record<string, any>[] = [];
  if (!Array.isArray(list)) return own;
  for (const entry of list)
    if (isObject(entry) && Array.isArray(entry.hooks))
      for (const h of entry.hooks) if (isObject(h) && h.command === command) own.push(h);
  return own;
}

function timeoutIssue(rel: string, event: string, expected: number, own: Record<string, any>[]): string | null {
  const wrong = own.find((h) => h.timeout !== expected);
  if (own.length && !wrong) return null;
  const found = wrong && wrong.timeout !== undefined ? String(wrong.timeout) : 'missing';
  return `${rel}: hooks.${event} timeout is ${found}, expected ${expected}; ${TIMEOUT_FIX}`;
}

function hookTimeoutIssues(repoRoot: string, rel: string, command: string, events: HookEvents): string[] {
  const read = readJsonFile(join(repoRoot, rel));
  if (!read.exists) return [];
  if (read.error) return [`${rel}: cannot parse; fix it or add the runtime's entries by hand`];
  const hooks = isObject(read.value) && isObject(read.value.hooks) ? read.value.hooks : {};
  const issues: string[] = [];
  for (const [event, expected] of Object.entries(events)) {
    const issue = timeoutIssue(rel, event, expected, ownHooks(hooks[event], command));
    if (issue) issues.push(issue);
  }
  return issues;
}

export const claudeTimeoutIssues = (repoRoot: string, command: string, events: HookEvents): string[] =>
  hookTimeoutIssues(repoRoot, '.claude/settings.json', command, events);
export const codexTimeoutIssues = (repoRoot: string, command: string, events: HookEvents): string[] =>
  hookTimeoutIssues(repoRoot, '.codex/hooks.json', command, events);

function planOpencode(repoRoot: string, pluginPath: string): WritePlan {
  const file = join(repoRoot, 'opencode.json');
  const refuse = (why: string): WritePlan => ({
    code: 1,
    messages: [`${file}: ${why}. Add ${JSON.stringify(pluginPath)} to "plugins" by hand.`],
    write: null,
  });
  const read = readJsonFile(file);
  if (read.error) return refuse(`not plain JSON (comments would be lost): ${read.error}`);
  const config = read.exists ? read.value : {};
  if (!isObject(config)) return refuse('must contain a JSON object');
  if (config.plugins !== undefined && !Array.isArray(config.plugins)) return refuse('"plugins" is not an array');
  const plugins: unknown[] = config.plugins ?? [];
  if (plugins.includes(pluginPath)) return { code: 0, messages: [], write: null };
  const next = { ...config, plugins: [...plugins, pluginPath] };
  return {
    code: 0,
    messages: [`added ${pluginPath} to ${file}`],
    write: () => writeFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`),
  };
}

function writePlan(plan: WritePlan): { code: number; messages: string[] } {
  if (plan.code === 0 && plan.write) plan.write();
  return { code: plan.code, messages: plan.messages };
}

export function mergeClaudeSettings(
  repoRoot: string,
  command: string,
  events: HookEvents,
): { code: number; messages: string[] } {
  return writePlan(planClaude(repoRoot, command, events));
}

export function mergeCodexHooks(
  repoRoot: string,
  command: string,
  events: HookEvents,
): { code: number; messages: string[] } {
  return writePlan(planCodex(repoRoot, command, events));
}

export function mergeOpencodeConfig(repoRoot: string, pluginPath: string): { code: number; messages: string[] } {
  return writePlan(planOpencode(repoRoot, pluginPath));
}

// The host configs install writes; without `codexEvents` `.codex/` is left alone.
function hostPlans(
  repoRoot: string,
  opts: { command: string; events: HookEvents; pluginPath: string; codexEvents?: HookEvents; codexCommand: string },
): WritePlan[] {
  const plans = [planClaude(repoRoot, opts.command, opts.events), planOpencode(repoRoot, opts.pluginPath)];
  if (opts.codexEvents) plans.push(planCodex(repoRoot, opts.codexCommand, opts.codexEvents));
  return plans;
}

function harnessConfigError(repoRoot: string): string | null {
  try {
    readHarnessConfig(repoRoot);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

export function installHookRuntime({
  sourceDir,
  repoRoot,
  mode = 'install',
  events,
  command = DEFAULT_CLAUDE_COMMAND,
  pluginPath = DEFAULT_OPENCODE_PLUGIN,
  codexEvents,
  codexCommand = DEFAULT_CODEX_COMMAND,
}: {
  sourceDir: string;
  repoRoot: string;
  mode?: InstallMode;
  events?: HookEvents;
  command?: string;
  pluginPath?: string;
  codexEvents?: HookEvents;
  codexCommand?: string;
}): InstallResult {
  const tool = planTool({ sourceDir, repoRoot, mode });
  const hosts = hostPlans(repoRoot, { command, events: events ?? {}, pluginPath, codexEvents, codexCommand });
  const messages: string[] = [];
  const configError = harnessConfigError(repoRoot);
  const plans = [tool, ...hosts];
  if (configError || plans.some((p) => p.code !== 0)) {
    for (const p of plans) if (p.code !== 0) messages.push(...p.messages);
    if (configError) messages.push(configError);
    return { code: 1, messages, changed: false };
  }
  // Host configs first, then copies, with the lock written last by tool.apply().
  for (const p of hosts) p.write?.();
  tool.apply();
  for (const p of plans) messages.push(...p.messages);
  noteTelemetrySettings(messages);
  return { code: 0, messages, changed: tool.changed || hosts.some((p) => Boolean(p.write)) };
}
