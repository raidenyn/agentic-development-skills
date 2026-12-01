// Reads the YAML frontmatter block of a SKILL.md with the yaml package in PyYAML's 1.1 mode.
// The package is imported lazily so the commit tools work without node_modules.
import { readFile } from 'node:fs/promises';

import type { CollectionTag, Document, ScalarTag, TagId, Tags } from 'yaml';

import { isMapping, PyFloat } from './pyformat.mts';

export type Frontmatter = {
  data: Record<string, unknown> | null;
  text: string;
  error: string | null;
};

/** Raised when the optional yaml package cannot be loaded. */
export class MissingYamlError extends Error {
  constructor() {
    super('yaml is required: pnpm install --frozen-lockfile');
    this.name = 'MissingYamlError';
  }
}

const BOOL_TAG = 'tag:yaml.org,2002:bool';
const FLOAT_TAG = 'tag:yaml.org,2002:float';

// PyYAML's bool and float resolvers. The library's 1.1 schema also accepts `y`, `n` and an
// unsigned exponent, so these replace its bool and float tags instead of following them.
const PY_BOOL = /^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;
const PY_TRUE = /^(?:yes|Yes|YES|true|True|TRUE|on|On|ON)$/;
const PY_FLOAT =
  /^(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9_]+(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;

/** PyYAML's float conversion: underscores dropped, `±.inf`/`.nan`, base-60 parts. */
function resolveFloat(value: string): number {
  const text = value.replaceAll('_', '').toLowerCase();
  const sign = text.startsWith('-') ? -1 : 1;
  const unsigned = text.startsWith('-') || text.startsWith('+') ? text.slice(1) : text;
  if (unsigned === '.inf') return sign * Infinity;
  if (unsigned === '.nan') return Number.NaN;
  if (unsigned.includes(':')) return sign * sexagesimal(unsigned);
  return sign * Number(unsigned);
}

function sexagesimal(value: string): number {
  const parts = value.split(':');
  let total = 0;
  let base = 1;
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    total += Number(parts[index]) * base;
    base *= 60;
  }
  return total;
}

const boolTag: ScalarTag = {
  tag: BOOL_TAG,
  default: true,
  test: PY_BOOL,
  resolve: (value) => PY_TRUE.test(value),
};

const floatTag: ScalarTag = {
  tag: FLOAT_TAG,
  default: true,
  test: PY_FLOAT,
  resolve: (value) => new PyFloat(resolveFloat(value)),
};

function isReplacedTag(tag: ScalarTag | CollectionTag | TagId): boolean {
  if (typeof tag === 'string') return false;
  return tag.tag === BOOL_TAG || tag.tag === FLOAT_TAG;
}

/** The function form is required: an array only appends after the built-in tags. */
export function pyYamlTags(tags: Tags): Tags {
  return [boolTag, floatTag, ...tags.filter((tag) => !isReplacedTag(tag))];
}

let yamlModule: typeof import('yaml') | null = null;

/** Loads the yaml package once; the commit tools still run without node_modules. */
export async function loadYaml(): Promise<typeof import('yaml')> {
  if (yamlModule !== null) return yamlModule;
  try {
    yamlModule = await import('yaml');
  } catch {
    throw new MissingYamlError();
  }
  return yamlModule;
}

/** True when the document has a map key that is not a scalar, resolved through an alias first. */
function hasNonScalarKey(yaml: typeof import('yaml'), doc: Document): boolean {
  let found = false;
  yaml.visit(doc, {
    Pair(_key, pair) {
      const key = yaml.isAlias(pair.key) ? pair.key.resolve(doc) : pair.key;
      if (!yaml.isScalar(key)) found = true;
    },
  });
  return found;
}

/** Python's `safe_load(...) or {}`: every falsy result, including an empty float, set or map. */
function isFalsy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (value instanceof PyFloat) return value.value === 0;
  if (value instanceof Set) return value.size === 0;
  if (value instanceof Map) return value.size === 0;
  return false;
}

function parseBlock(yaml: typeof import('yaml'), text: string, block: string): Frontmatter {
  const doc = yaml.parseDocument(block, {
    version: '1.1',
    uniqueKeys: false,
    logLevel: 'error',
    customTags: pyYamlTags,
  });
  const invalid = doc.errors[0] ?? doc.warnings[0];
  if (invalid) return { data: null, text, error: `frontmatter is not valid YAML: ${invalid.message}` };
  if (hasNonScalarKey(yaml, doc)) {
    return { data: null, text, error: 'frontmatter is not valid YAML: map keys must be scalars' };
  }
  const value: unknown = doc.toJS();
  if (isFalsy(value)) return { data: {}, text, error: null };
  if (!isMapping(value)) return { data: null, text, error: 'frontmatter must be a YAML mapping' };
  return { data: value, text, error: null };
}

/** Reads a SKILL.md and parses its opening `---` block, normalizing CRLF and lone CR to LF. */
export async function readFrontmatter(path: string): Promise<Frontmatter> {
  const yaml = await loadYaml();
  const text = (await readFile(path, 'utf8')).replace(/\r\n?/g, '\n');
  if (!text.startsWith('---\n')) {
    return { data: null, text, error: "SKILL.md must start with a '---' YAML frontmatter block" };
  }
  const end = text.indexOf('\n---', 4);
  if (end === -1) return { data: null, text, error: "frontmatter block is not closed with '---'" };
  return parseBlock(yaml, text, text.slice(4, end));
}
