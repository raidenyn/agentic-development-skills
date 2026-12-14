import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SchemaApi } from './conductor.types.mts';
import {
  clip,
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
} as unknown as SchemaApi;

function invalid(value: unknown, phase: 'plan' | 'implement', reason?: string) {
  const r = validateResult(value, phase);
  assert.equal(r.ok, false);
  if (reason !== undefined && !r.ok) assert.equal(r.reason, reason);
}

describe('schemas', () => {
  it('taskResultSchema is one struct with optional fields', () => {
    const { struct } = taskResultSchema(S) as { struct: Record<string, any> };
    assert.deepEqual(struct.kind, { literals: ['done', 'question', 'waiting', 'stopped'] });
    assert.deepEqual(struct.phase, { optional: { literals: ['plan', 'implement', 'item'] } });
    for (const k of ['head', 'pullRequest', 'text', 'parked', 'for', 'reason']) {
      assert.deepEqual(struct[k], { optional: { string: true } });
    }
  });

  it('switchResultSchema has a nullable read-back', () => {
    const { struct } = switchResultSchema(S) as { struct: Record<string, any> };
    assert.deepEqual(Object.keys(struct), ['configured', 'readBack', 'sent', 'ended', 'detail']);
    assert.deepEqual(struct.readBack.nullOr.struct.options, S.Unknown);
  });

  it('payloadSchema names the six RunInput fields', () => {
    const { struct } = payloadSchema(S) as { struct: Record<string, any> };
    assert.deepEqual(struct, {
      board: S.String,
      repo: S.String,
      issue: S.Number,
      attempt: S.Number,
      ready: S.String,
      project: S.String,
    });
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
