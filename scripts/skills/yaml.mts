// The yaml package in PyYAML's 1.1 mode, for the one job that needs a YAML parser: build-pages finds the
// place of the release stamp in a SKILL.md with it. The package is imported lazily, so every other
// command works without node_modules.
import type { CollectionTag, ScalarTag, TagId, Tags } from 'yaml';

/** Raised when the optional yaml package cannot be loaded. */
export class MissingYamlError extends Error {
  constructor() {
    super('yaml is required: pnpm install --frozen-lockfile');
    this.name = 'MissingYamlError';
  }
}

/** A YAML float, kept apart from integers as Python does. */
class PyFloat {
  readonly value: number;

  constructor(value: number) {
    this.value = value;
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

/** Loads the yaml package once; throws MissingYamlError when it is not installed. */
export async function loadYaml(): Promise<typeof import('yaml')> {
  if (yamlModule !== null) return yamlModule;
  try {
    yamlModule = await import('yaml');
  } catch {
    throw new MissingYamlError();
  }
  return yamlModule;
}
