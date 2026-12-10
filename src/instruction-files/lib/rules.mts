// The scoped-rule group (design D7), porting veles's `check_rules`, `_check_rule_frontmatter`,
// `_rule_references` and `_scope_for`: every file under `rules.dir` is a flat `<scope>-<topic>.md`
// with a known, longest-match scope, a size cap (`repoCap` for `repo`), parsed frontmatter with
// per-kind rules, and a mention in its scope's instruction file. A moved rule is skipped here so its
// old path is not reported twice (Task 12 reports the moved group).
import type { Finding } from './finding.types.mts';
import { FrontmatterError, parseFrontmatter } from './frontmatter.mts';
import { scopeFor, scopes } from './scopes.mts';
import type { Scope } from './scopes.types.mts';
import type { RulesSettings, Settings } from './settings.types.mts';
import type { Snapshot } from './snapshot.types.mts';

const MD = '.md';
const KEYS = ['globs', 'paths'];
// The frontmatter's values by key; block and flow lists are arrays.
type Frontmatter = Record<string, string | string[]>;
// A rule path that is not the tail of a longer path or name (veles's `RULE_REFERENCE_RE`).
const REFERENCE_PREFIX = '(?<![A-Za-z0-9_./\\\\~-])';
const REFERENCE_NAME = '/([A-Za-z0-9._-]+\\.md)(?![A-Za-z0-9._-])';

type Classified = { finding: Finding } | { scope: Scope };

function error(path: string, message: string): Finding {
  return { severity: 'error', path, message };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The scope file's reference regex, `<dir>` escaped and the name's whole-path boundaries intact. */
function referenceRegex(dir: string): RegExp {
  return new RegExp(`${REFERENCE_PREFIX}${escapeRegExp(dir)}${REFERENCE_NAME}`, 'g');
}

/** The file's scope, or the first naming finding that stops it (veles's name/scope/topic order). */
function classifyRule(path: string, dir: string, relative: string, all: Scope[]): Classified {
  if (relative.includes('/')) return { finding: error(path, `is in a subdirectory; \`${dir}/\` is flat`) };
  if (!relative.endsWith(MD)) {
    return { finding: error(path, `does not end with \`${MD}\`; name rules \`<scope>-<topic>.md\``) };
  }
  const name = relative.slice(0, -MD.length);
  const scope = scopeFor(name, all);
  if (scope === null) return { finding: error(path, 'has no known scope; name rules `<scope>-<topic>.md`') };
  if (name.length === scope.name.length + 1) {
    return { finding: error(path, 'has an empty topic; name rules `<scope>-<topic>.md`') };
  }
  return { scope };
}

/** `repo` rules are always on: `trigger: always_on` and no patterns. */
function repoFrontmatterFindings(path: string, frontmatter: Frontmatter): Finding[] {
  const findings: Finding[] = [];
  if (frontmatter.trigger !== 'always_on') findings.push(error(path, 'must have frontmatter `trigger: always_on`'));
  for (const key of KEYS) {
    if (Object.hasOwn(frontmatter, key)) {
      findings.push(error(path, `must not set \`${key}\`; \`repo\` rules are always on`));
    }
  }
  return findings;
}

/** One `globs`/`paths` pattern list, or the finding that rejects it. */
function patternFinding(
  path: string,
  key: string,
  value: string | string[] | undefined,
  prefix: string,
): Finding | null {
  if (value === undefined) return error(path, `must set \`${key}\` to patterns under \`${prefix}\``);
  if (!Array.isArray(value)) return error(path, `\`${key}\` must be a YAML list, not a scalar`);
  if (value.some((item) => item.includes('{') || item.includes('}'))) {
    return error(path, `\`${key}\` must not use brace expansion`);
  }
  if (value.some((item) => item.split('/').includes('..'))) {
    return error(path, `\`${key}\` must not use parent-directory traversal`);
  }
  const outside = value.filter((item) => !item.startsWith(prefix));
  if (outside.length > 0) {
    const got = outside.map((item) => `"${item}"`).join(', ');
    return error(path, `\`${key}\` must list patterns under \`${prefix}\`, got ${got}`);
  }
  return null;
}

function sameList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** A node rule globs its folder: `trigger: glob`, equal `globs` and `paths` lists under the folder. */
function nodeFrontmatterFindings(path: string, folder: string, frontmatter: Frontmatter): Finding[] {
  const findings: Finding[] = [];
  if (frontmatter.trigger !== 'glob') findings.push(error(path, 'must have frontmatter `trigger: glob`'));
  const prefix = `${folder}/`;
  const values: Record<string, string[]> = {};
  for (const key of KEYS) {
    const problem = patternFinding(path, key, frontmatter[key], prefix);
    if (problem !== null) {
      findings.push(problem);
      continue;
    }
    values[key] = frontmatter[key] as string[];
  }
  const globs = values.globs;
  const paths = values.paths;
  if (globs !== undefined && paths !== undefined && !sameList(globs, paths)) {
    findings.push(error(path, '`paths` must match `globs`'));
  }
  return findings;
}

function frontmatterFindings(path: string, scope: Scope, frontmatter: Frontmatter): Finding[] {
  if (scope.folder === null) return repoFrontmatterFindings(path, frontmatter);
  return nodeFrontmatterFindings(path, scope.folder, frontmatter);
}

/**
 * A named rule's size, text and frontmatter: the size comes from the snapshot and an oversized rule
 * is never read, so its content cannot add a second finding (veles's own comment says this).
 */
function contentFindings(rules: RulesSettings, snap: Snapshot, path: string, scope: Scope): Finding[] {
  const cap = scope.folder === null ? rules.repoCap : rules.cap;
  const size = snap.size(path);
  if (size !== null && size > cap) return [error(path, `is ${size} bytes; the rule size cap is ${cap} bytes`)];
  const text = snap.read(path);
  if (text === null) return [error(path, 'cannot be read')];
  try {
    return frontmatterFindings(path, scope, parseFrontmatter(text));
  } catch (err) {
    if (err instanceof FrontmatterError) return [error(path, `has invalid frontmatter: ${err.message}`)];
    throw err;
  }
}

/** Map each scope's instruction file to the rule paths it mentions (veles's `_rule_references`). */
export function ruleReferences(s: Settings, snap: Snapshot): Map<string, Set<string>> {
  const references = new Map<string, Set<string>>();
  const dir = s.rules?.dir;
  if (dir === undefined) return references;
  const regex = referenceRegex(dir);
  for (const scope of scopes(s)) {
    const text = snap.read(scope.agents);
    if (text === null) continue;
    const paths = new Set([...text.matchAll(regex)].map((match) => `${dir}/${match[1]}`));
    if (paths.size > 0) references.set(scope.agents, paths);
  }
  return references;
}

/** Each checked rule must be listed by its scope's instruction file. */
function listingFindings(scoped: Map<string, Scope>, references: Map<string, Set<string>>): Finding[] {
  const findings: Finding[] = [];
  for (const path of [...scoped.keys()].sort()) {
    const scope = scoped.get(path) as Scope;
    if (references.get(scope.agents)?.has(path)) continue;
    findings.push(error(path, `is not listed in ${scope.agents}`));
  }
  return findings;
}

/** A mentioned rule path that does not exist, unless it is a moved rule's old path. */
function missingReferenceFindings(
  references: Map<string, Set<string>>,
  known: Set<string>,
  moved: Set<string>,
  dir: string,
): Finding[] {
  const findings: Finding[] = [];
  const movedPaths = new Set([...moved].map((name) => `${dir}/${name}`));
  for (const agents of [...references.keys()].sort()) {
    for (const path of [...(references.get(agents) as Set<string>)].sort()) {
      if (known.has(path) || movedPaths.has(path)) continue;
      findings.push(error(path, `is referenced by ${agents} but does not exist`));
    }
  }
  return findings;
}

function movedNames(rules: RulesSettings): Set<string> {
  return new Set(Object.keys(rules.moved ?? {}));
}

/**
 * The scoped-rule group: naming, size, frontmatter and listings per scope file, then a mentioned
 * rule that does not exist. Empty when `rules` is absent; a moved rule is skipped by both halves.
 */
export function ruleFindings(s: Settings, snap: Snapshot): Finding[] {
  const rules = s.rules;
  if (rules === null) return [];
  const all = scopes(s);
  const findings: Finding[] = [];
  const scoped = new Map<string, Scope>();
  const moved = movedNames(rules);
  for (const path of snap.files) {
    if (!path.startsWith(`${rules.dir}/`)) continue;
    const relative = path.slice(rules.dir.length + 1);
    const classified = classifyRule(path, rules.dir, relative, all);
    if ('finding' in classified) {
      findings.push(classified.finding);
      continue;
    }
    if (moved.has(relative)) continue;
    scoped.set(path, classified.scope);
    findings.push(...contentFindings(rules, snap, path, classified.scope));
  }
  const references = ruleReferences(s, snap);
  findings.push(...listingFindings(scoped, references));
  findings.push(...missingReferenceFindings(references, new Set(snap.files), moved, rules.dir));
  return findings;
}
