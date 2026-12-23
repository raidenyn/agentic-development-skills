// The rule-engine config section (spec "Config section and rules folder"): `stops` lists the stops it
// switches on, and `rules` the shipped rules it enables, by name without `.md`. The engine knows no
// name of its own: what a plug-in offers is passed in, and a name nobody offers is reported.
import type { Offered, SectionParse } from './stops-config.types.mts';
export const TOOL = 'rule-engine';

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

const KEYS: readonly string[] = ['stops', 'rules'];

// `stops` and `rules` are the only keys the section may name.
function sectionKey(key: string, parse: SectionParse): void {
  if (!KEYS.includes(key)) parse.errors.push(`unknown key "${key}" in "${TOOL}"`);
}

// One list entry: a string that is not a repeat.
function listEntry(key: string, label: string, entry: unknown, parse: SectionParse, seen: Set<string>): boolean {
  if (typeof entry !== 'string') {
    parse.errors.push(`"${key}" in "${TOOL}" must hold only strings`);
    return false;
  }
  if (seen.has(entry)) {
    parse.errors.push(`duplicate ${label} "${entry}" in "${TOOL}"`);
    return false;
  }
  seen.add(entry);
  return true;
}

// The value of `stops` or `rules`: when present it must be an array of non-repeating strings.
function listValue(key: 'stops' | 'rules', label: string, value: unknown, parse: SectionParse): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    parse.errors.push(`"${key}" in "${TOOL}" must be an array of strings`);
    return;
  }
  const seen = new Set<string>();
  for (const entry of value) if (listEntry(key, label, entry, parse, seen)) parse[key].push(entry as string);
}

// The names nobody offers, as one line each.
function unknownNames(parse: SectionParse, offered: Offered): string[] {
  const lines = (label: string, names: string[], known: readonly string[], verb: string) =>
    names
      .filter((name) => !known.includes(name))
      .map(
        (name) =>
          `unknown ${label} "${name}" in "${TOOL}" (${verb}: ${known.length === 0 ? 'none' : known.join(', ')})`,
      );
  return [
    ...lines('stop predicate', parse.stops, offered.stops, 'known'),
    ...lines('rule', parse.rules, offered.rules, 'shipped'),
  ];
}

/**
 * The stops the config section switches on, the shipped rules it enables, every error of shape in
 * it (an unknown key, a `stops` or `rules` value that is not a list of strings, a duplicate) and,
 * when `offered` is given, every name no loaded plug-in ships or offers. An error switches nothing on,
 * so a broken section never leaves a rule half-accepted; an unknown name leaves the others on.
 */
export function stopsConfig(
  section: unknown,
  offered?: Offered,
): { stops: string[]; rules: string[]; errors: string[]; unknown: string[] } {
  const nothing = (errors: string[]) => ({ stops: [], rules: [], errors, unknown: [] });
  if (section === undefined) return nothing([]);
  if (!isObject(section)) return nothing([`"${TOOL}" must be an object`]);
  const parse: SectionParse = { stops: [], rules: [], errors: [] };
  for (const key of Object.keys(section)) sectionKey(key, parse);
  listValue('stops', 'stop predicate', section.stops, parse);
  listValue('rules', 'rule', section.rules, parse);
  if (parse.errors.length > 0) return nothing(parse.errors);
  return { ...parse, unknown: offered === undefined ? [] : unknownNames(parse, offered) };
}
