// The always-on and moved rule groups (design D7), porting veles's `check_always_on_rules` and
// `check_moved_rules`: `rules.dir` holds exactly the configured `repo-*` rules listed by the root
// file, and a moved rule has one home, its new path, with no stale copy or mention.
import type { Finding } from './finding.types.mts';
import { ruleReferences } from './rules.mts';
import { scopeFor, scopes } from './scopes.mts';
import type { Scope } from './scopes.types.mts';
import type { RulesSettings, Settings } from './settings.types.mts';
import type { Snapshot } from './snapshot.types.mts';

const MD = '.md';
const REPO = 'repo';

function error(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

/**
 * The `repo-*` rule names under `rules.dir`, in the snapshot's file order (veles's
 * `_repo_rule_files`): flat, `.md`, a known `repo` scope and a non-empty topic.
 */
function repoRuleNames(snap: Snapshot, dir: string, all: Scope[]): string[] {
  const prefix = `${dir}/`;
  const names: string[] = [];
  for (const path of snap.files) {
    if (!path.startsWith(prefix)) continue;
    const relative = path.slice(prefix.length);
    if (relative.includes('/') || !relative.endsWith(MD)) continue;
    const name = relative.slice(0, -MD.length);
    const scope = scopeFor(name, all);
    if (scope?.name !== REPO || name.length === REPO.length + 1) continue;
    names.push(relative);
  }
  return names;
}

/** A present `repo-*` rule outside `alwaysOn`, except a moved rule, which `movedFindings` owns. */
function extraRuleFindings(present: string[], rules: RulesSettings, alwaysOn: string[]): Finding[] {
  const expected = new Set(alwaysOn);
  const moved = new Set(Object.keys(rules.moved ?? {}));
  const findings: Finding[] = [];
  for (const name of present) {
    if (expected.has(name) || moved.has(name)) continue;
    findings.push(
      error(
        `${rules.dir}/${name}`,
        'is a `repo-*` rule other than the always-on ones; hook-deliver it or scope it to a node',
      ),
    );
  }
  return findings;
}

/** Every configured always-on rule must exist under `rules.dir`. */
function missingRuleFindings(present: string[], rules: RulesSettings, alwaysOn: string[]): Finding[] {
  const names = new Set(present);
  const findings: Finding[] = [];
  for (const name of alwaysOn) {
    if (names.has(name)) continue;
    findings.push(
      error(`${rules.dir}/${name}`, `is missing; \`${rules.dir}/\` must hold the always-on \`repo-*\` rules`),
    );
  }
  return findings;
}

/** The root file, not a node file, must list every always-on rule. */
function unlistedRuleFindings(
  rootPath: string,
  rules: RulesSettings,
  alwaysOn: string[],
  references: Map<string, Set<string>>,
): Finding[] {
  const listed = references.get(rootPath);
  const findings: Finding[] = [];
  for (const name of alwaysOn) {
    const path = `${rules.dir}/${name}`;
    if (listed?.has(path)) continue;
    findings.push(error(rootPath, `does not list \`${path}\`; the always-on rules must be listed`));
  }
  return findings;
}

/** One moved name: its old file, its new path and every scope file that still lists the old path. */
function movedNameFindings(
  dir: string,
  name: string,
  target: string,
  known: Set<string>,
  references: Map<string, Set<string>>,
  agentsPaths: string[],
): Finding[] {
  const path = `${dir}/${name}`;
  const message = `the rule moved: it now lives at \`${target}\``;
  const findings: Finding[] = [];
  if (known.has(path)) findings.push(error(path, `must not exist; ${message}`));
  if (!known.has(target)) findings.push(error(target, 'is missing; the moved rule must exist at its new path'));
  for (const agents of agentsPaths) {
    if (references.get(agents)?.has(path)) findings.push(error(agents, `lists \`${path}\`; ${message}`));
  }
  return findings;
}

/**
 * The always-on group: an extra `repo-*` rule, a missing configured rule and a configured rule the
 * root file does not list. Empty when `rules.alwaysOn` is not set.
 */
export function alwaysOnFindings(s: Settings, snap: Snapshot): Finding[] {
  const rules = s.rules;
  if (rules === null || rules.alwaysOn === null) return [];
  const alwaysOn = rules.alwaysOn;
  const present = repoRuleNames(snap, rules.dir, scopes(s));
  const references = ruleReferences(s, snap);
  return [
    ...extraRuleFindings(present, rules, alwaysOn),
    ...missingRuleFindings(present, rules, alwaysOn),
    ...unlistedRuleFindings(s.root.path, rules, alwaysOn, references),
  ];
}

/**
 * The moved group: a moved rule's old file still present, a mention of its old path in a scope
 * file, and a missing new path. Empty when `rules.moved` is not set.
 */
export function movedFindings(s: Settings, snap: Snapshot): Finding[] {
  const rules = s.rules;
  if (rules === null || rules.moved === null) return [];
  const moved = rules.moved;
  const known = new Set(snap.files);
  const references = ruleReferences(s, snap);
  const agentsPaths = [...references.keys()].sort();
  return Object.keys(moved)
    .sort()
    .flatMap((name) => movedNameFindings(rules.dir, name, moved[name], known, references, agentsPaths));
}
