import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunInput, SchemaApi } from './conductor.types.mts';
import { clip, isRestart, payloadSchema } from './result.mts';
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

/** Whether the payload schema accepts `payload` as one of its two variants. */
function accepts(payload: unknown): boolean {
  return decodes(payloadSchema(S), payload);
}

describe('schemas', () => {});

describe('payloadSchema', () => {
  const ordinary = { board: 'b', repo: 'o/r', issue: 7, attempt: 1, ready: 'R', project: '/p' };
  const restart = {
    board: 'b',
    repo: 'o/r',
    issue: 7,
    attempt: 2,
    project: '/p',
    resume: 'implement',
    restart: 9,
    branch: 'feature/7',
  };

  it('is the union of the two variants, with project required in both', () => {
    const { union } = payloadSchema(S) as { union: { struct: Record<string, any> }[] };
    assert.equal(union.length, 2);
    assert.deepEqual(union[0]?.struct, {
      board: S.String,
      repo: S.String,
      issue: S.Number,
      attempt: { literals: [1] },
      ready: S.String,
      project: S.String,
      admittedBy: { optional: { string: true } },
    });
    assert.deepEqual(union[1]?.struct, {
      board: S.String,
      repo: S.String,
      issue: S.Number,
      attempt: S.Number,
      project: S.String,
      resume: { literals: ['plan', 'implement', 'care'] },
      restart: S.Number,
      branch: S.String,
      worktree: { optional: { string: true } },
      takeoversSeen: { optional: { array: S.Number } },
      admittedBy: { optional: { string: true } },
    });
  });

  it('the schema accepts an ordinary start and a restart', () => {
    assert.equal(accepts(ordinary), true);
    assert.equal(accepts({ ...ordinary, admittedBy: 'tick-1' }), true);
    assert.equal(accepts(restart), true);
    assert.equal(accepts({ ...restart, worktree: '/w', takeoversSeen: [4], admittedBy: 'tick-1' }), true);
  });

  it('the schema refuses ready with attempt 2', () => {
    assert.equal(accepts({ ...ordinary, attempt: 2 }), false);
  });

  it('the schema refuses resume without restart', () => {
    const { restart: _restart, ...withoutRestart } = restart;
    assert.equal(accepts(withoutRestart), false);
  });

  it('the schema refuses a payload with neither ready nor resume', () => {
    const { ready: _ready, ...neither } = ordinary;
    assert.equal(accepts(neither), false);
  });

  it('payloadSchema gives the host one array of members, not variadic arguments', () => {
    const calls: unknown[][] = [];
    const recording = {
      ...S,
      Union: (...args: unknown[]) => {
        calls.push(args);
        return { union: args[0] };
      },
    } as unknown as SchemaApi;
    payloadSchema(recording);
    assert.deepEqual(
      calls.map((args) => args.length),
      [1],
    );
    const members = calls[0]?.[0];
    assert.ok(Array.isArray(members));
    assert.equal(members.length, 2);
  });

  it('isRestart tells the two variants apart', () => {
    assert.equal(isRestart(ordinary), false);
    assert.equal(isRestart(restart as unknown as RunInput), true);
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
