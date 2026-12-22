// The hooked-rules config section (design D8, "Config section and rules folder"; design D4): `stops`
// lists the stop predicates it switches on, and `rules` the shipped rules it enables, by name without
// `.md`. A rule's `stops` entries may name only the predicates switched on here.
import type { SectionParse } from './stops-config.types.mts';
export const TOOL = 'hooked-rules';

/** The predicate that holds a conductor-run phase open until the run mark records its hand-off. */
export const CONDUCTOR_PHASE_OPEN = 'conductor-phase-open';

/** The stop predicates this version knows; every one must be listed here before a rule may name it. */
export const STOP_PREDICATES: readonly string[] = [CONDUCTOR_PHASE_OPEN, 'superspec-finalize-pending'];

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

const KEYS: readonly string[] = ['stops', 'rules'];

// `stops` and `rules` are the only keys the section may name.
function sectionKey(key: string, parse: SectionParse): void {
  if (!KEYS.includes(key)) parse.errors.push(`unknown key "${key}" in "${TOOL}"`);
}

// One `stops` entry: a string, not a duplicate and a known predicate; a valid one is switched on.
function stopEntry(entry: unknown, parse: SectionParse, seen: Set<string>): void {
  if (typeof entry !== 'string') {
    parse.errors.push(`"stops" in "${TOOL}" must hold only strings`);
  } else if (seen.has(entry)) {
    parse.errors.push(`duplicate stop predicate "${entry}" in "${TOOL}"`);
  } else if (!STOP_PREDICATES.includes(entry)) {
    seen.add(entry);
    parse.errors.push(`unknown stop predicate "${entry}" in "${TOOL}" (known: ${STOP_PREDICATES.join(', ')})`);
  } else {
    seen.add(entry);
    parse.stops.push(entry);
  }
}

// The `stops` value: when present it must be an array of known, non-duplicate predicate strings.
function stopsValue(value: unknown, parse: SectionParse): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    parse.errors.push(`"stops" in "${TOOL}" must be an array of strings`);
    return;
  }
  const seen = new Set<string>();
  for (const entry of value) stopEntry(entry, parse, seen);
}

// One `rules` entry: a string, not a duplicate and, when the shipped list is known, a shipped name.
function ruleEntry(entry: unknown, parse: SectionParse, seen: Set<string>, shipped?: readonly string[]): void {
  if (typeof entry !== 'string') {
    parse.errors.push(`"rules" in "${TOOL}" must hold only strings`);
  } else if (seen.has(entry)) {
    parse.errors.push(`duplicate rule "${entry}" in "${TOOL}"`);
  } else {
    seen.add(entry);
    if (shipped === undefined || shipped.includes(entry)) parse.rules.push(entry);
    else
      parse.errors.push(
        `unknown rule "${entry}" in "${TOOL}" (shipped: ${shipped.length === 0 ? 'none' : shipped.join(', ')})`,
      );
  }
}

// The `rules` value: when present it must be an array of non-duplicate shipped rule names.
function rulesValue(value: unknown, parse: SectionParse, shipped?: readonly string[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    parse.errors.push(`"rules" in "${TOOL}" must be an array of strings`);
    return;
  }
  const seen = new Set<string>();
  for (const entry of value) ruleEntry(entry, parse, seen, shipped);
}

/**
 * The predicates the config section switches on, the shipped rules it enables, and every error in
 * it: an unknown key, a `stops` or `rules` value that is not a list of strings, a duplicate, an
 * unknown predicate, and a rule name `shipped` does not hold (unchecked when `shipped` is not given).
 * Any error switches nothing on, so a broken section never leaves a rule half-accepted.
 */
export function stopsConfig(
  section: unknown,
  shipped?: readonly string[],
): { stops: string[]; rules: string[]; errors: string[] } {
  if (section === undefined) return { stops: [], rules: [], errors: [] };
  if (!isObject(section)) return { stops: [], rules: [], errors: [`"${TOOL}" must be an object`] };
  const parse: SectionParse = { stops: [], rules: [], errors: [] };
  for (const key of Object.keys(section)) sectionKey(key, parse);
  stopsValue(section.stops, parse);
  rulesValue(section.rules, parse, shipped);
  if (parse.errors.length === 0) return parse;
  return { stops: [], rules: [], errors: parse.errors };
}
