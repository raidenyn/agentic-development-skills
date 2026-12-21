// The verify-gate records (design D3, D4): one `harness.verify_run` per gate run that started the
// command, its block fields, its trigger time and the report batch handed to the runtime.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runRecord, timeOf, withRecords } from './report.mts';
import type { HandlerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { GateResult } from './gate.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import { HANG_GUARD_MS } from '../../../../../tests/support/process.mts';

const ctx = (extra: Partial<HandlerContext> = {}): HandlerContext =>
  ({
    repoRoot: '/repo/secret',
    host: 'claude-code',
    sessionId: 's-1',
    agentId: 'main',
    deadline: Date.now() + HANG_GUARD_MS,
    signal: new AbortController().signal,
    receivedAt: 1_700_000_000_123,
    config: {},
    proof: async () => null,
    trace: () => {},
    failClosed: () => {},
    ...extra,
  }) as HandlerContext;

const passed = (extra: Partial<GateResult> = {}): GateResult => ({
  status: 'passed',
  text: '',
  durationMs: 1500,
  exitKind: 'exit',
  ...extra,
});

const record = (r: GateResult, trigger: 'edit' | 'task' | 'turn-end' = 'edit', extra = {}, charge?: any) =>
  runRecord(r, trigger, ctx(extra), charge);

test('passed edit: common fields and no block or phase fields', () => {
  const r = record(passed());
  assert.ok(r);
  assert.equal(r.name, 'harness.verify_run');
  assert.equal(r.sessionId, 's-1');
  assert.equal(r.agentId, 'main');
  assert.equal(r.host, 'claude-code');
  assert.equal(r.timeMs, 1_700_000_000_123);
  assert.deepEqual(r.fields, {
    trigger: 'edit',
    status: 'passed',
    exit_kind: 'exit',
    duration_ms: 1500,
    time_source: 'receipt',
  });
  const text = JSON.stringify(r);
  assert.doesNotMatch(text, /repo\/secret/);
  assert.doesNotMatch(text, /src\/a\.ts/);
});

test('failed run keeps its exit kind, duration and phases', () => {
  const r = record(passed({ status: 'failed', exitKind: 'timeout', durationMs: 42, phases: 'lint:13:1' }));
  assert.equal(r?.fields.status, 'failed');
  assert.equal(r?.fields.exit_kind, 'timeout');
  assert.equal(r?.fields.duration_ms, 42);
  assert.equal(r?.fields.phases, 'lint:13:1');
});

test('charged turn end carries block_n', () => {
  const r = record(passed({ status: 'failed' }), 'turn-end', {}, { charged: true, n: 1 });
  assert.equal(r?.fields.block_n, 1);
  assert.equal('block_limit' in (r?.fields ?? {}), false);
});

test('a refusal for a limit carries block_limit', () => {
  for (const limit of [3, 10]) {
    const r = record(passed({ status: 'failed' }), 'turn-end', {}, { charged: false, limit });
    assert.equal(r?.fields.block_limit, limit);
    assert.equal('block_n' in (r?.fields ?? {}), false);
  }
});

test('a busy counter carries neither block field', () => {
  const r = record(passed({ status: 'failed' }), 'turn-end', {}, { busy: true, limit: 3 });
  assert.equal('block_n' in (r?.fields ?? {}), false);
  assert.equal('block_limit' in (r?.fields ?? {}), false);
});

test('no charge carries neither block field', () => {
  const r = record(passed({ status: 'failed' }), 'turn-end');
  assert.equal('block_n' in (r?.fields ?? {}), false);
  assert.equal('block_limit' in (r?.fields ?? {}), false);
});

test('an aborted result is a failed run with exit_kind aborted', () => {
  const r = record({ status: 'failed', text: '', aborted: true, durationMs: 900, exitKind: 'aborted' }, 'turn-end');
  assert.equal(r?.fields.status, 'failed');
  assert.equal(r?.fields.exit_kind, 'aborted');
});

test('time: hostCreatedAt wins and time_source is host', () => {
  const t = timeOf(ctx({ hostCreatedAt: 1_700_000_000_456.9 }), 'turn-end', 1);
  assert.deepEqual(t, { timeMs: 1_700_000_000_456, source: 'host' });
});

test('time: an OpenCode turn end without hostCreatedAt is receipt-late', () => {
  const t = timeOf(ctx({ host: 'opencode', receivedAt: 111 }), 'turn-end', 1);
  assert.deepEqual(t, { timeMs: 111, source: 'receipt-late' });
});

test('time: every other trigger is receipt with the receipt time', () => {
  const t = timeOf(ctx({ host: 'opencode', receivedAt: 222 }), 'edit', 1);
  assert.deepEqual(t, { timeMs: 222, source: 'receipt' });
  const claude = timeOf(ctx({ host: 'claude-code', receivedAt: 333 }), 'turn-end', 1);
  assert.deepEqual(claude, { timeMs: 333, source: 'receipt' });
  const direct = timeOf(ctx({ receivedAt: undefined }), 'turn-end', 444);
  assert.deepEqual(direct, { timeMs: 444, source: 'receipt' });
});

test('skipped, contended and an untimed result build no record', () => {
  assert.equal(runRecord({ status: 'skipped', text: '' }, 'edit', ctx()), null);
  assert.equal(runRecord({ status: 'contended', text: '' }, 'edit', ctx()), null);
  assert.equal(runRecord({ status: 'passed', text: '' }, 'edit', ctx()), null);
});

test('withRecords reports once on resolve and on throw, and never when empty', async () => {
  const seen: HarnessEventRecord[][] = [];
  const c = ctx({ report: (records) => seen.push(records) });
  const value = await withRecords(c, async (records) => {
    records.push({ name: 'x', sessionId: 's', agentId: 'a', host: 'h', fields: {} });
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.length, 1);

  const thrown: HarnessEventRecord[][] = [];
  await assert.rejects(
    withRecords(ctx({ report: (records) => thrown.push(records) }), async (records) => {
      records.push({ name: 'y', sessionId: 's', agentId: 'a', host: 'h', fields: {} });
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(thrown.length, 1);

  let empty = 0;
  await withRecords(ctx({ report: () => empty++ }), async () => 1);
  assert.equal(empty, 0);
});

test('withRecords never changes the result when the report throws', async () => {
  const c = ctx({
    report: () => {
      throw new Error('report failed');
    },
  });
  assert.equal(
    await withRecords(c, async (records) => {
      records.push({ name: 'x', sessionId: 's', agentId: 'a', host: 'h', fields: {} });
      return 7;
    }),
    7,
  );
});
