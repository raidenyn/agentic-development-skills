import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SchemaApi } from './conductor.types.mts';
import {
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
    invalid({ kind: 'done', phase: 'implement', head: HEAD }, 'implement');
    invalid({ kind: 'done', phase: 'implement', pullRequest: 'u' }, 'implement');
    assert.equal(
      validateResult({ kind: 'done', phase: 'implement', head: HEAD, pullRequest: 'u' }, 'implement').ok,
      true,
    );
  });
  it('rejects a done of another phase', () => {
    invalid({ kind: 'done', phase: 'implement', head: HEAD, pullRequest: 'u' }, 'plan');
    invalid({ kind: 'done', phase: 'item', head: HEAD }, 'plan');
    invalid({ kind: 'done', phase: 'item', head: HEAD }, 'implement');
  });
  it('lower-cases an upper-case head', () => {
    const r = validateResult({ kind: 'done', phase: 'plan', head: `${'ABCDEF'.repeat(6)}ABCD` }, 'plan');
    assert.deepEqual(r, { ok: true, value: { kind: 'done', phase: 'plan', head: `${'abcdef'.repeat(6)}abcd` } });
  });
  it('rejects a 39-character or non-hex head', () => {
    invalid({ kind: 'done', phase: 'plan', head: 'a'.repeat(39) }, 'plan');
    invalid({ kind: 'done', phase: 'plan', head: `${'a'.repeat(39)}g` }, 'plan');
  });
  it('checks a question', () => {
    invalid({ kind: 'question', text: '' }, 'plan');
    assert.deepEqual(validateResult({ kind: 'question', text: 'Q', parked: 'device' }, 'plan'), {
      ok: true,
      value: { kind: 'question', text: 'Q', parked: 'device' },
    });
  });
  it('checks waiting and stopped', () => {
    invalid({ kind: 'waiting' }, 'plan');
    invalid({ kind: 'stopped', reason: '' }, 'plan');
    assert.equal(validateResult({ kind: 'waiting', for: 'checks' }, 'plan').ok, true);
    assert.equal(validateResult({ kind: 'stopped', reason: 'x' }, 'plan').ok, true);
  });
  it('rejects a non-object and an unknown kind', () => {
    invalid(null, 'plan', 'no step result');
    invalid('done', 'plan', 'no step result');
    invalid({ kind: 'other' }, 'plan');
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
  it('rejects a long detail, a missing field and a bad read-back', () => {
    assert.equal(validateSwitchResult({ ...ok, detail: 'x'.repeat(501) }).ok, false);
    assert.equal(validateSwitchResult({ ...ok, detail: 'x'.repeat(500) }).ok, true);
    const { ended: _e, ...rest } = ok;
    assert.equal(validateSwitchResult(rest).ok, false);
    assert.equal(validateSwitchResult({ ...ok, readBack: { model: 'm' } }).ok, false);
    assert.equal(validateSwitchResult(null).ok, false);
  });
});
