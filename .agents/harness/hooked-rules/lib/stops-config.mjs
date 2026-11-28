// Generated from src/hooked-rules/lib/stops-config.mts by scripts/build.mts. Do not edit.
// The hooked-rules config section (design D8, "Config section and rules folder"): `stops` is the
// section's only key, a list of the stop predicates it switches on. A rule's `stops` entries may
// name only the predicates switched on here.
export const TOOL = 'hooked-rules';

/** The stop predicates this version knows; every one must be listed here before a rule may name it. */
export const STOP_PREDICATES = ['superspec-finalize-pending'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The predicates the config section switches on, and every error in it: an unknown key, a `stops`
 * value that is not a list of strings, a duplicate, and an unknown predicate. Any error switches
 * nothing on, so a broken section never leaves a rule half-accepted.
 */
export function stopsConfig(section) {
  if (section === undefined) return { stops: [], errors: [] };
  if (!isObject(section)) return { stops: [], errors: [`"${TOOL}" must be an object`] };
  const errors = [];
  const stops = [];
  for (const key of Object.keys(section)) {
    if (key !== 'stops') errors.push(`unknown key "${key}" in "${TOOL}"`);
  }
  const value = section.stops;
  if (value !== undefined) {
    if (!Array.isArray(value)) {
      errors.push(`"stops" in "${TOOL}" must be an array of strings`);
    } else {
      const seen = new Set();
      for (const entry of value) {
        if (typeof entry !== 'string') {
          errors.push(`"stops" in "${TOOL}" must hold only strings`);
        } else if (seen.has(entry)) {
          errors.push(`duplicate stop predicate "${entry}" in "${TOOL}"`);
        } else if (!STOP_PREDICATES.includes(entry)) {
          seen.add(entry);
          errors.push(`unknown stop predicate "${entry}" in "${TOOL}" (known: ${STOP_PREDICATES.join(', ')})`);
        } else {
          seen.add(entry);
          stops.push(entry);
        }
      }
    }
  }
  return errors.length === 0 ? { stops, errors } : { stops: [], errors };
}
