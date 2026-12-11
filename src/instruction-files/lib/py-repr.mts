// Python's `%r` for strings (design D7), copied from `scripts/skills/pyformat.mts` because the
// shipped tool cannot import `scripts/`: the quote choice, the `\\ \n \r \t` escapes, and every
// non-printable character as `\xNN`, `\uNNNN` or `\UNNNNNNNN`, so a ported veles message matches.

// Python's str.isprintable() rejects every code point in these general categories but the space.
const NON_PRINTABLE = /[\p{C}\p{Z}]/u;

const SIMPLE_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function escapeCodePoint(char: string): string {
  const codePoint = char.codePointAt(0) as number;
  if (codePoint < 0x100) return `\\x${hex(codePoint, 2)}`;
  if (codePoint < 0x10000) return `\\u${hex(codePoint, 4)}`;
  return `\\U${hex(codePoint, 8)}`;
}

function escapeChar(char: string, quote: string): string {
  const simple = SIMPLE_ESCAPES[char];
  if (simple !== undefined) return simple;
  if (char === quote) return `\\${char}`;
  if (char !== ' ' && NON_PRINTABLE.test(char)) return escapeCodePoint(char);
  return char;
}

/** Python repr() of a string: `'` unless the string holds one and no `"`, then the escapes. */
export function pyRepr(value: string): string {
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  let out = quote;
  for (const char of value) out += escapeChar(char, quote);
  return out + quote;
}
