// Python str(), repr() and ensure_ascii formatting for the messages the ported scripts print.
// asciiJson lives in the skill-authoring module's api/ and is exported again here for pages.mts.
import { asciiJson } from '../../modules/skill-authoring/api/lib/template.mts';

export { asciiJson };

// Python's str.isprintable() rejects every code point in these general categories but the space.
const NON_PRINTABLE = /[\p{C}\p{Z}]/u;

/** True only for plain objects: dates, Set, Map and arrays are not mappings. */
export function isMapping(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function escapeCodePoint(char: string): string {
  const codePoint = char.codePointAt(0) as number;
  if (codePoint < 0x100) return `\\x${hex(codePoint, 2)}`;
  if (codePoint < 0x10000) return `\\u${hex(codePoint, 4)}`;
  return `\\U${hex(codePoint, 8)}`;
}

const SIMPLE_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

function escapeChar(char: string, quote: string): string {
  const simple = SIMPLE_ESCAPES[char];
  if (simple !== undefined) return simple;
  if (char === quote) return `\\${quote}`;
  if (char !== ' ' && NON_PRINTABLE.test(char)) return escapeCodePoint(char);
  return char;
}

/** Python repr() of a string: quote choice, then `\\ \n \r \t` and the non-printable escapes. */
function quoteString(value: string): string {
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  let out = quote;
  for (const char of value) out += escapeChar(char, quote);
  return out + quote;
}

function mappingRepr(value: Record<string, unknown>): string {
  const parts = Object.entries(value).map(([key, item]) => `${pyRepr(key)}: ${pyRepr(item)}`);
  return `{${parts.join(', ')}}`;
}

/** Python repr(): strings quoted, arrays and plain objects recursively, everything else via pyStr. */
export function pyRepr(v: unknown): string {
  if (typeof v === 'string') return quoteString(v);
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (isMapping(v)) return mappingRepr(v);
  return pyStr(v);
}

/** Python str(): None/True/False, repr for collections, the text itself for a string. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (Array.isArray(v) || isMapping(v)) return pyRepr(v);
  return String(v);
}
