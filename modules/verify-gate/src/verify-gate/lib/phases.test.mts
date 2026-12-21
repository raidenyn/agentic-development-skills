// The phase file (design D2, spec "Phases of a run"): valid lines in file order, invalid lines
// dropped, names normalized, `ms` rounded and capped, at most 32 entries, and a bounded read.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodePhases, PHASE_MAX_BYTES, PHASE_MAX_ENTRIES, PHASE_MAX_MS, readPhases } from './phases.mts';

const line = (value: unknown): string => JSON.stringify(value);
const scratch = (): string => mkdtempSync(join(tmpdir(), 'agent-harness-phases-'));

test('mixed lines: valid ones in order, unknown names are other, cached is kept', () => {
  const text = [
    line({ phase: 'lint', ms: 12.6, ok: true }),
    'not json',
    line({ phase: 'deploy', ms: 3, ok: false }),
    line({ phase: 'test', ms: 0, ok: true, cached: true }),
  ].join('\n');
  assert.equal(encodePhases(text), 'lint:13:1,other:3:0,test:0:1:1');
});

test('invalid ms or flags are dropped', () => {
  const text = [
    line({ phase: 'lint', ms: -1, ok: true }),
    line({ phase: 'lint', ms: '5', ok: true }),
    '{"phase":"lint","ms":1e999,"ok":true}',
    line({ phase: 'lint', ms: 5, ok: 1 }),
    line({ phase: 'lint', ms: 5, ok: true, cached: 'yes' }),
  ].join('\n');
  assert.equal(encodePhases(text), undefined);
});

test('ms is rounded and capped at one day', () => {
  assert.equal(encodePhases(line({ phase: 'build', ms: 9e9, ok: true })), 'build:86400000:1');
});

test('at most 32 entries are kept, later ones dropped', () => {
  const text = Array.from({ length: 40 }, (_, i) => line({ phase: 'test', ms: i, ok: true })).join('\n');
  const phases = encodePhases(text) as string;
  assert.equal(phases.split(',').length, 32);
  assert.equal(phases.split(',')[0], 'test:0:1');
  assert.equal(phases.split(',').at(-1), 'test:31:1');
});

test('empty text and a missing file have no phases', () => {
  assert.equal(encodePhases(''), undefined);
  assert.equal(readPhases('/nonexistent/agent-harness-phases.jsonl'), undefined);
});

test('non-object JSON lines are ignored and a non-string phase is other', () => {
  assert.equal(encodePhases(['[]', '5', 'null'].join('\n')), undefined);
  assert.equal(encodePhases(line({ phase: 5, ms: 2, ok: true })), 'other:2:1');
});

test('a non-regular file has no phases', { skip: process.platform === 'win32' }, () => {
  const dir = scratch();
  try {
    assert.equal(readPhases('/dev/null'), undefined);
    assert.equal(readPhases(dir), undefined, 'a directory');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the reader stops at one MiB', () => {
  const dir = scratch();
  try {
    const file = join(dir, 'phases.jsonl');
    // A valid line before the boundary, more than one MiB of filler, then a valid line past it.
    writeFileSync(
      file,
      `${line({ phase: 'lint', ms: 7, ok: true })}\n${'x'.repeat(PHASE_MAX_BYTES + 1)}\n${line({ phase: 'build', ms: 5, ok: true })}\n`,
    );
    assert.equal(readPhases(file), 'lint:7:1', 'the valid line past the boundary must be ignored');
    assert.equal(PHASE_MAX_BYTES, 1 << 20);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cached false keeps the flag as 0', () => {
  assert.equal(encodePhases(line({ phase: 'build', ms: 5, ok: true, cached: false })), 'build:5:1:0');
});

test('the contract bounds are 32 entries and one day', () => {
  assert.equal(PHASE_MAX_ENTRIES, 32);
  assert.equal(PHASE_MAX_MS, 86_400_000);
});
