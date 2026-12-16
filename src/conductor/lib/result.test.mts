import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Phase, RunInput, SchemaApi } from './conductor.types.mts';
import {
  boardPhase,
  clip,
  isRestart,
  payloadSchema,
  switchResultSchema,
  taskResultSchema,
  validateResult,
  validateSwitchResult,
} from './result.mts';

const HEAD = 'a'.repeat(40);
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

function invalid(value: unknown, phase: Phase, reason?: string) {
  const r = validateResult(value, phase);
  assert.equal(r.ok, false);
  if (reason !== undefined && !r.ok) assert.equal(r.reason, reason);
}

describe('schemas', () => {
  it('taskResultSchema is one struct with optional fields', () => {
    const { struct } = taskResultSchema(S) as { struct: Record<string, any> };
    assert.deepEqual(struct.kind, { literals: ['done', 'question', 'waiting', 'stopped'] });
    assert.deepEqual(struct.phase, { optional: { literals: ['plan', 'implement', 'care', 'item'] } });
    for (const k of ['head', 'pullRequest', 'text', 'parked', 'for', 'reason']) {
      assert.deepEqual(struct[k], { optional: { string: true } });
    }
  });

  it('switchResultSchema has a nullable read-back', () => {
    const { struct } = switchResultSchema(S) as { struct: Record<string, any> };
    assert.deepEqual(Object.keys(struct), ['configured', 'readBack', 'sent', 'ended', 'detail']);
    assert.deepEqual(struct.readBack.nullOr.struct.options, S.Unknown);
  });
});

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

describe('validateResult', () => {
  it('rejects a plan done without a head', () => {
    invalid({ kind: 'done', phase: 'plan' }, 'plan', 'a plan done needs a 40-character head');
  });
  it('accepts a plan done with a head', () => {
    assert.deepEqual(validateResult({ kind: 'done', phase: 'plan', head: HEAD }, 'plan'), {
      ok: true,
      value: { kind: 'done', phase: 'plan', head: HEAD },
    });
  });
  it('checks an implement done', () => {
    invalid({ kind: 'done', phase: 'implement', head: HEAD }, 'implement', 'an implement done needs the pull request');
    invalid(
      { kind: 'done', phase: 'implement', pullRequest: 'u' },
      'implement',
      'an implement done needs a 40-character head',
    );
    assert.equal(
      validateResult({ kind: 'done', phase: 'implement', head: HEAD, pullRequest: 'u' }, 'implement').ok,
      true,
    );
  });
  it('rejects a done of another phase', () => {
    invalid({ kind: 'done', phase: 'implement', head: HEAD, pullRequest: 'u' }, 'plan', 'a done names the plan phase');
    invalid({ kind: 'done', phase: 'item', head: HEAD }, 'plan', 'a done names the plan phase');
    invalid({ kind: 'done', phase: 'item', head: HEAD }, 'implement', 'a done names the implement phase');
  });
  it('Item done without a head', () => {
    assert.deepEqual(validateResult({ kind: 'done', phase: 'item' }, 'item'), {
      ok: true,
      value: { kind: 'done', phase: 'item' },
    });
    assert.deepEqual(validateResult({ kind: 'done', phase: 'item', head: HEAD }, 'item'), {
      ok: true,
      value: { kind: 'done', phase: 'item' },
    });
  });
  it('Care done without a head', () => {
    invalid({ kind: 'done', phase: 'care' }, 'care', 'a care done needs a 40-character head');
    assert.deepEqual(validateResult({ kind: 'done', phase: 'care', head: HEAD }, 'care'), {
      ok: true,
      value: { kind: 'done', phase: 'care', head: HEAD },
    });
  });
  it('Implement done from a care turn', () => {
    invalid({ kind: 'done', phase: 'implement', head: HEAD, pullRequest: 'u' }, 'care', 'a done names the care phase');
  });
  it('lower-cases an upper-case head', () => {
    const r = validateResult({ kind: 'done', phase: 'plan', head: `${'ABCDEF'.repeat(6)}ABCD` }, 'plan');
    assert.deepEqual(r, { ok: true, value: { kind: 'done', phase: 'plan', head: `${'abcdef'.repeat(6)}abcd` } });
  });
  it('rejects a 39-character or non-hex head', () => {
    invalid({ kind: 'done', phase: 'plan', head: 'a'.repeat(39) }, 'plan', 'a plan done needs a 40-character head');
    invalid(
      { kind: 'done', phase: 'plan', head: `${'a'.repeat(39)}g` },
      'plan',
      'a plan done needs a 40-character head',
    );
  });
  it('checks a question', () => {
    invalid({ kind: 'question', text: '' }, 'plan', 'a question needs text');
    invalid({ kind: 'question', text: 'Q', parked: 3 }, 'plan', 'parked must be a string');
    assert.deepEqual(validateResult({ kind: 'question', text: 'Q', parked: 'device' }, 'plan'), {
      ok: true,
      value: { kind: 'question', text: 'Q', parked: 'device' },
    });
  });
  it('Item question of 60,000 characters passes and 60,001 fails; plan clips them', () => {
    const limit = 'q'.repeat(60_000);
    assert.deepEqual(validateResult({ kind: 'question', text: limit }, 'item'), {
      ok: true,
      value: { kind: 'question', text: limit },
    });
    invalid({ kind: 'question', text: `${limit}q` }, 'item');
    assert.equal(validateResult({ kind: 'question', text: `${limit}q` }, 'plan').ok, true);
  });
  it('checks waiting and stopped', () => {
    invalid({ kind: 'waiting' }, 'plan', 'a waiting needs what it waits for');
    invalid({ kind: 'stopped', reason: '' }, 'plan', 'a stopped needs a reason');
    assert.equal(validateResult({ kind: 'waiting', for: 'checks' }, 'plan').ok, true);
    assert.equal(validateResult({ kind: 'stopped', reason: 'x' }, 'plan').ok, true);
  });
  it('rejects a non-object and an unknown kind', () => {
    invalid(null, 'plan', 'no step result');
    invalid('done', 'plan', 'no step result');
    invalid({ kind: 'other' }, 'plan', 'unknown step result kind');
  });
});

describe('boardPhase', () => {
  it('item gives plan and every other phase itself', () => {
    assert.equal(boardPhase('item'), 'plan');
    assert.equal(boardPhase('plan'), 'plan');
    assert.equal(boardPhase('implement'), 'implement');
    assert.equal(boardPhase('care'), 'care');
  });
});

describe('clip', () => {
  it('cuts agent text to 500 characters and keeps shorter text', () => {
    assert.equal(clip('x'.repeat(501)), 'x'.repeat(500));
    assert.equal(clip('short'), 'short');
  });
});

describe('validateSwitchResult', () => {
  const ok = { configured: false, readBack: null, sent: false, ended: false, detail: 'refused' };
  it('accepts a null read-back', () => {
    assert.deepEqual(validateSwitchResult(ok), { ok: true, value: ok });
  });
  it('accepts a model read-back', () => {
    const readBack = { instanceId: 'i', model: 'm', options: [] };
    assert.equal(validateSwitchResult({ ...ok, readBack }).ok, true);
  });
  it('accepts a read-back without options, as the schema does', () => {
    assert.equal(validateSwitchResult({ ...ok, readBack: { instanceId: 'i', model: 'm' } }).ok, true);
  });
  it('rejects a long detail, a missing field and a bad read-back', () => {
    assert.deepEqual(validateSwitchResult({ ...ok, detail: 'x'.repeat(501) }), {
      ok: false,
      reason: 'detail must be a string of at most 500 characters',
    });
    assert.equal(validateSwitchResult({ ...ok, detail: 'x'.repeat(500) }).ok, true);
    const { ended: _e, ...rest } = ok;
    assert.deepEqual(validateSwitchResult(rest), {
      ok: false,
      reason: 'a switch result needs configured, sent and ended booleans',
    });
    assert.deepEqual(validateSwitchResult({ ...ok, readBack: { model: 'm' } }), {
      ok: false,
      reason: 'readBack must be a model selection or null',
    });
    assert.deepEqual(validateSwitchResult(null), { ok: false, reason: 'no switch result' });
  });
});
