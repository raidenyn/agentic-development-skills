// The Agent Skills conventions, held once: the name, description, metadata, frontmatter keys and size
// checks. Every caller parses the SKILL.md itself and passes the values in; nothing here reads a file.
import type { Report, Show } from './conventions.types.mts';

export const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*\n?$/;
export const SPEC_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
export const RESERVED_PREFIXES = ['claude-', 'anthropic-', 'anthropics-', 'cc-plugin-'];
export const RESERVED_NAMES = new Set(['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);
export const MAX_SKILL_LINES = 500;

/** Python len() of a string: code points, not UTF-16 units. */
function length(value: string): number {
  return [...value].length;
}

/** True only for plain objects: arrays, dates and class instances are not maps. */
function isMapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

/** Required, code-point length, character set, then the names Claude Code reserves. */
export function checkName(name: unknown, where: string, errors: string[]): void {
  if (typeof name !== 'string' || name === '') {
    errors.push(`${where}: name is required`);
    return;
  }
  if (length(name) > 64) errors.push(`${where}: name '${name}' is longer than 64 characters`);
  if (!NAME_RE.test(name)) {
    errors.push(
      `${where}: name '${name}' must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen`,
    );
  }
  if (RESERVED_NAMES.has(name) || RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) {
    errors.push(`${where}: name '${name}' is reserved by Claude Code for plugins`);
  }
}

/** Required, at most 1024 code points, no angle brackets, and it starts with "Use when". */
export function checkDescription(desc: unknown, where: string, errors: string[]): void {
  if (typeof desc !== 'string' || desc.trim() === '') {
    errors.push(`${where}: description is required`);
    return;
  }
  const chars = length(desc);
  if (chars > 1024) errors.push(`${where}: description is ${chars} characters (max 1024)`);
  if (desc.includes('<') || desc.includes('>')) {
    errors.push(`${where}: description must not contain '<' or '>'`);
  }
  if (!desc.startsWith('Use when')) errors.push(`${where}: description must start with "Use when"`);
}

/** Absent, or a map whose values are all strings. */
export function checkMetadata(meta: unknown, where: string, errors: string[]): void {
  if (meta === null || meta === undefined) return;
  const stringValues = isMapping(meta) && Object.values(meta).every((value) => typeof value === 'string');
  if (!stringValues) errors.push(`${where}: metadata must be a map of string values (quote numbers)`);
}

/** A skill installed alone needs its terms of use named; the caller decides the level. */
export function checkLicense(license: unknown, where: string, out: string[]): void {
  if (typeof license !== 'string' || license.trim() === '') {
    out.push(`${where}: no license; name one, for example license: MIT`);
  }
}

/** Every check of one parsed frontmatter and its file text; `show` formats the non-string values. */
export function checkFrontmatter(
  fm: Record<string, unknown>,
  dirName: string,
  where: string,
  text: string,
  report: Report,
  show: Show,
): void {
  const { errors, warnings } = report;
  checkName(fm.name, where, errors);
  if (fm.name !== dirName) {
    errors.push(`${where}: name '${show(fm.name)}' must match its directory '${dirName}'`);
  }
  checkDescription(fm.description, where, errors);
  checkMetadata(fm.metadata, where, errors);
  const extra = Object.keys(fm)
    .filter((key) => !SPEC_KEYS.has(key))
    .sort();
  if (extra.length > 0) {
    warnings.push(
      `${where}: non-spec keys ${show(extra)} work in Claude Code but are rejected by claude.ai and the Skills API`,
    );
  }
  const lines = text.split('\n').length;
  if (lines > MAX_SKILL_LINES) {
    warnings.push(
      `${where}: ${lines} lines; consider moving detail into references/ (guideline is under ${MAX_SKILL_LINES})`,
    );
  }
}
