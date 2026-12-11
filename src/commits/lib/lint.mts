// The lint core (design D4): one message in, its findings in the order the base check, the body rules
// and the conventional rules report them. Pure: no file system and no git, so every rule has a unit
// test over an in-memory message.
import { checkBase } from './base.mts';
import type { Finding } from './lint.types.mts';
import { parseMessage } from './parse.mts';
import type { Mode, Parsed } from './parse.types.mts';
import { passPatterns } from './settings.mts';
import type { Settings } from './settings.types.mts';

// Task 3.1 fills this in: the body rules of design D5 add their findings after the base check.
function bodyFindings(_parsed: Parsed, _s: Settings): Finding[] {
  return [];
}

// Task 4.2 fills this in: the twelve conventional rules of design D6 report in alphabetical order.
function conventionalFindings(_parsed: Parsed, _s: Settings, _limit: number): Finding[] {
  return [];
}

/**
 * The findings of one message, in design D4's order. A message with no header passes (git aborts an
 * empty one itself), and so does a file or range header matching a pass pattern; title mode applies
 * no pass patterns (design D2).
 */
export function lintMessage(text: string, mode: Mode, s: Settings, commentChar = '#'): Finding[] {
  const parsed = parseMessage(text, mode, commentChar);
  const header = parsed.header;
  if (header === null) return [];
  if (mode !== 'title' && passPatterns(s).some((pattern) => pattern.test(header))) return [];
  const limit = mode === 'title' ? s.titleMax : s.headerMax;
  return [...checkBase(header, limit, s), ...bodyFindings(parsed, s), ...conventionalFindings(parsed, s, limit)];
}
