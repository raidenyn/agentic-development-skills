// Python str(), repr() and ensure_ascii formatting for the messages the ported scripts print.
// Python keeps floats apart from integers, so the YAML float tag resolves to a PyFloat.

/** A YAML float: pyStr prints it in Python float repr form, not as an integer. */
export class PyFloat {
  readonly value: number;

  constructor(value: number) {
    this.value = value;
  }
}

// Python's str.isprintable() rejects every code point in these general categories but the space.
const NON_PRINTABLE = /[\p{C}\p{Z}]/u;

/** True only for plain objects: dates, PyFloat, Set, Map and arrays are not mappings. */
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

/** Fixed form of the shortest digits, with `.0` when the value is integral. */
function fixedForm(digits: string, exponent: number): string {
  const point = exponent + 1;
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}.0`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Exponent form with a signed exponent of at least two digits, as Python repr prints it. */
function exponentForm(digits: string, exponent: number): string {
  const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
  return `${mantissa}e${exponent < 0 ? '-' : '+'}${Math.abs(exponent).toString().padStart(2, '0')}`;
}

/** Python float repr(): the shortest round-trip digits, in exponent form past 1e-4 and 1e16. */
function floatRepr(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (value === Infinity) return 'inf';
  if (value === -Infinity) return '-inf';
  const sign = Object.is(value, -0) || value < 0 ? '-' : '';
  const [mantissa, exponentText] = Math.abs(value).toExponential().split('e') as [string, string];
  const digits = mantissa.replace('.', '');
  const exponent = Number(exponentText);
  if (exponent < -4 || exponent >= 16) return `${sign}${exponentForm(digits, exponent)}`;
  return `${sign}${fixedForm(digits, exponent)}`;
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

/** Python str(): None/True/False, repr for collections, float repr for PyFloat, dates as YYYY-MM-DD. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (v instanceof PyFloat) return floatRepr(v.value);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v) || isMapping(v)) return pyRepr(v);
  return String(v);
}

/** Python json.dumps(ensure_ascii=True): every UTF-16 unit from 0x7f up becomes `\uXXXX`. */
export function asciiJson(json: string): string {
  return json.replace(/[\u007f-\uffff]/g, (unit) => `\\u${hex(unit.charCodeAt(0), 4)}`);
}
