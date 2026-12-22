import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SchemaApi } from './conductor.types.mts';
import { clip, payloadSchema } from './result.mts';
const S = {
  Unknown: { unknown: true },
  String: { string: true },
  Number: { number: true },
  Boolean: { boolean: true },
  Null: { null: true },
  Struct: (fields: unknown) => ({ struct: fields }),
  optional: (inner: unknown) => ({ optional: inner }),
  Literals: (values: unknown) => ({ literals: values }),
  NullOr: (inner: unknown) => ({ nullOr: inner }),
  Array: (inner: unknown) => ({ array: inner }),
  Union: (members: unknown[]) => ({ union: members }),
} as unknown as SchemaApi;

/** The fake Schema description, read as the host decodes a value: a struct's other keys are ignored, as Effect's are. */
function decodes(schema: any, value: unknown): boolean {
  if (schema.optional !== undefined) return value === undefined || decodes(schema.optional, value);
  if (schema.union !== undefined) return (schema.union as unknown[]).some((variant) => decodes(variant, value));
  if (schema.struct !== undefined) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const fields = schema.struct as Record<string, any>;
    return Object.entries(fields).every(([key, field]) => decodes(field, (value as Record<string, unknown>)[key]));
  }
  if (schema.literals !== undefined) return (schema.literals as unknown[]).includes(value);
  if (schema.array !== undefined) return Array.isArray(value) && value.every((item) => decodes(schema.array, item));
  if (schema.string !== undefined) return typeof value === 'string';
  if (schema.number !== undefined) return typeof value === 'number';
  if (schema.boolean !== undefined) return typeof value === 'boolean';
  if (schema.null !== undefined) return value === null;
  return schema.unknown !== undefined;
}

/** Whether the payload schema accepts `payload`. */
function accepts(payload: unknown): boolean {
  return decodes(payloadSchema(S), payload);
}

describe('schemas', () => {});

describe('payloadSchema', () => {
  const start = { board: 'b', repo: 'o/r', issue: 7, attempt: 1, ready: 'R', project: '/p' };

  it('accepts a first attempt with its Ready stamp, and nothing else', () => {
    assert.equal(accepts(start), true);
    assert.equal(accepts({ ...start, admittedBy: 'tick-1' }), true);
    assert.equal(accepts({ ...start, attempt: 2 }), false);
    for (const key of Object.keys(start)) {
      const { [key as keyof typeof start]: _left, ...rest } = start;
      assert.equal(accepts(rest), false, key);
    }
  });
});

describe('validateResult', () => {});

describe('boardPhase', () => {});

describe('clip', () => {
  it('cuts agent text to 500 characters and keeps shorter text', () => {
    assert.equal(clip('x'.repeat(501)), 'x'.repeat(500));
    assert.equal(clip('short'), 'short');
  });
});
