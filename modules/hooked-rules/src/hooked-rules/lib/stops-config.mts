// The hooked-rules config section (design D8, "Config section and rules folder"): `stops` is the
// section's only key, a list of the stop predicates it switches on. A rule's `stops` entries may
// name only the predicates switched on here.
import type { SectionParse } from './stops-config.types.mts';
export const TOOL = 'hooked-rules';

/** The predicate that holds a conductor-run phase open until the run mark records its hand-off. */
export const CONDUCTOR_PHASE_OPEN = 'conductor-phase-open';

/** The stop predicates this version knows; every one must be listed here before a rule may name it. */
export const STOP_PREDICATES: readonly string[] = [CONDUCTOR_PHASE_OPEN, 'superspec-finalize-pending'];

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

// The `stops` key is the only key the section may name.
function sectionKey(key: string, parse: SectionParse): void {
  if (key !== 'stops') parse.errors.push(`unknown key "${key}" in "${TOOL}"`);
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

/**
 * The predicates the config section switches on, and every error in it: an unknown key, a `stops`
 * value that is not a list of strings, a duplicate, and an unknown predicate. Any error switches
 * nothing on, so a broken section never leaves a rule half-accepted.
 */
export function stopsConfig(section: unknown): { stops: string[]; errors: string[] } {
  if (section === undefined) return { stops: [], errors: [] };
  if (!isObject(section)) return { stops: [], errors: [`"${TOOL}" must be an object`] };
  const parse: SectionParse = { stops: [], errors: [] };
  for (const key of Object.keys(section)) sectionKey(key, parse);
  stopsValue(section.stops, parse);
  return parse.errors.length === 0 ? { stops: parse.stops, errors: parse.errors } : { stops: [], errors: parse.errors };
}
