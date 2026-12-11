// The base header check (design D4): today's two reasons, the code-point length first and only then
// the header pattern. With squashSuffix one trailing " (#N)" is dropped before both checks, while the
// invalid-header message still quotes the header the mode picked.
import type { Finding } from './lint.types.mts';
import { headerPattern } from './settings.mts';
import type { Settings } from './settings.types.mts';

// The squash suffix GitHub appends, dropped once at the end of the header (design D4).
const SQUASH_SUFFIX = / \(#\d+\)$/u;

/** The header the checks read: one trailing " (#N)" dropped when the setting is on (design D4). */
export function checkedHeader(header: string, s: Settings): string {
  return s.squashSuffix ? header.replace(SQUASH_SUFFIX, '') : header;
}

/** The three-line invalid-header message, unchanged from today's checkHeader. */
function invalidHeader(header: string, types: string[]): string {
  return (
    `invalid commit header: '${header}'\n` +
    "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
    `types: ${types.join(', ')}`
  );
}

/** The base reason a header fails for, or none: the length first, then the pattern (design D4). */
export function checkBase(header: string, limit: number, s: Settings): Finding[] {
  const checked = checkedHeader(header, s);
  const length = [...checked].length;
  if (length > limit) return [{ severity: 'error', text: `header is ${length} characters (max ${limit})` }];
  if (!headerPattern(s).test(checked)) return [{ severity: 'error', text: invalidHeader(header, s.types) }];
  return [];
}
