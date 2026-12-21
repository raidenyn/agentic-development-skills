// The lint entry point (design D4): the groups in design order, one `<severity> <path>: <message>`
// line per finding, exit 1 on any error, and the repository at the edge: the work-tree check first,
// then one git snapshot, then the settings, and a failing git query as one `error <repo>: <message>`
// line instead of a stack trace.
import { resolve } from 'node:path';

import { isWorkTree } from '../../../../hook-runtime/api/lib/state.mts';
import { claudeMdFindings } from './claude-md.mts';
import { fileFindings } from './files.mts';
import type { Finding } from './finding.types.mts';
import { legacyFindings } from './legacy.mts';
import { linkFindings } from './links.mts';
import { alwaysOnFindings, movedFindings } from './rule-sets.mts';
import { ruleFindings } from './rules.mts';
import { readSettings, TOOL } from './settings.mts';
import type { Settings } from './settings.types.mts';
import { execGit, gitSnapshot, GitError } from './snapshot.mts';
import type { GitRunner, Snapshot } from './snapshot.types.mts';

const CONFIG = '.agents/harness.json';

/** Every check group, in design D4's order: legacy, root and nodes and map, CLAUDE.md, rules, always-on, moved, links. */
export const GROUPS: ReadonlyArray<(s: Settings, snap: Snapshot) => Finding[]> = [
  legacyFindings,
  fileFindings,
  claudeMdFindings,
  ruleFindings,
  alwaysOnFindings,
  movedFindings,
  linkFindings,
];

/** Every finding, in the groups' order. Each group sorts its own paths, as veles does. */
export function lint(s: Settings, snap: Snapshot): Finding[] {
  return GROUPS.flatMap((group) => group(s, snap));
}

/** One output line: `<severity> <path>: <message>`. */
export function formatFinding(f: Finding): string {
  return `${f.severity} ${f.path}: ${f.message}`;
}

/** 1 when any finding is an error, else 0; a warning-only run passes. */
export function exitCode(findings: Finding[]): 0 | 1 {
  return findings.some((f) => f.severity === 'error') ? 1 : 0;
}

/** The line of a failing git query; anything else is a bug and propagates. */
function gitFailure(root: string, err: unknown): string {
  if (err instanceof GitError) return `error ${root}: ${err.message}`;
  throw err;
}

function emit(out: (s: string) => unknown, lines: readonly string[], code: number): number {
  for (const line of lines) out(`${line}\n`);
  return code;
}

/**
 * `lint` for the repository at `repoRoot`, writing every line to `out` (stdout) and returning the
 * exit code. The work-tree check runs first, the snapshot is built before the settings are read, and
 * a failing git query, from the snapshot or from any group, is one `error <repo>: <message>` line.
 */
export function runLint(
  repoRoot: string,
  out: (s: string) => unknown,
  run?: GitRunner,
  workTree: (dir: string) => boolean = isWorkTree,
): number {
  const root = resolve(repoRoot);
  if (!workTree(root)) return emit(out, [`error ${root}: ${root} is not a git work tree`], 1);
  let snap: Snapshot;
  try {
    snap = gitSnapshot(root, run ?? execGit(root));
  } catch (err) {
    return emit(out, [gitFailure(root, err)], 1);
  }
  const { settings, errors } = readSettings(root);
  if (settings === null)
    return emit(
      out,
      errors.map((e) => `error ${CONFIG}: ${e}`),
      1,
    );
  let findings: Finding[];
  try {
    findings = lint(settings, snap);
  } catch (err) {
    return emit(out, [gitFailure(root, err)], 1);
  }
  if (findings.length === 0) return emit(out, [`${TOOL}: ok`], 0);
  return emit(out, findings.map(formatFinding), exitCode(findings));
}
