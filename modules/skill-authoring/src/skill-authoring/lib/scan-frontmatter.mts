// What a skill's frontmatter asks for: the tools it pre-approves and the capabilities it declares for its
// bundled scripts. Hidden text in a decoded value is found here, as a quoted value may escape it.
import { hiddenCodes } from './scan-text.mts';
import type { Capability, RuleFinding } from './scan.types.mts';

export const CAPABILITIES: readonly Capability[] = ['process', 'network', 'write', 'credentials'];

const EVERYTHING = /^(?:\*|Bash|PowerShell|[\w.:-]+\((?:\*|\*\*|:\*)\))$/;

const isMapping = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const atTop = (rule: string, message: string): RuleFinding => ({ level: 'error', rule, line: 1, message });

/** The entries of allowed-tools: split at commas and spaces that are outside parentheses. */
function toolEntries(value: string): string[] {
  return value.match(/[^\s,(]+(?:\([^)]*\))?/g) ?? [];
}

function permissions(value: unknown): RuleFinding[] {
  if (typeof value !== 'string') return [];
  return toolEntries(value)
    .filter((entry) => EVERYTHING.test(entry))
    .map((entry) => atTop('wildcard-permission', `allowed-tools '${entry}' allows everything`));
}

/** Every string value of the frontmatter with the key it is under. */
function strings(data: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(data).flatMap(([key, value]): [string, string][] => {
    if (typeof value === 'string') return [[prefix + key, value]];
    return isMapping(value) ? strings(value, `${prefix}${key}.`) : [];
  });
}

function hiddenValues(data: Record<string, unknown>): RuleFinding[] {
  return strings(data).flatMap(([key, value]) => {
    const codes = value.split('\n').flatMap((line) => hiddenCodes(line));
    if (codes.length === 0) return [];
    return [atTop('hidden-character', `hidden character ${codes.join(', ')} in frontmatter '${key}'`)];
  });
}

const words = (value: unknown): string[] =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((word) => word.trim())
        .filter(Boolean)
    : [];

const isCapability = (word: string): word is Capability => (CAPABILITIES as readonly string[]).includes(word);

export function scanFrontmatter(data: Record<string, unknown>): { findings: RuleFinding[]; declared: Set<Capability> } {
  const metadata = isMapping(data.metadata) ? data.metadata : {};
  const declared = words(metadata.capabilities);
  const invalid = declared
    .filter((word) => !isCapability(word))
    .map((word) => atTop('invalid-capability', `unknown capability '${word}' in metadata.capabilities`));
  return {
    findings: [...hiddenValues(data), ...permissions(data['allowed-tools']), ...invalid],
    declared: new Set(declared.filter(isCapability)),
  };
}
