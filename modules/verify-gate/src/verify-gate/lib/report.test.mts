// The verify-gate records (design D3, D4): one `harness.verify_run` per gate run that started the
// command, its block fields, its trigger time and the report batch handed to the runtime.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregate, runRecord, timeOf, withRecords } from './report.mts';
import type { HandlerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { GateResult } from './gate.mts';
import type { Outcome, TierResult } from './tier.types.mts';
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

// ---- a tiered run is one record -----------------------------------------------------------------

const outcome = (id: string, from: number, to: number, extra: Partial<Outcome> = {}): Outcome => ({
  id,
  state: 'passed',
  tail: 'secret output',
  startedAt: from,
  endedAt: to,
  exitKind: 'exit',
  ...extra,
});
const broken = (exitKind: 'exit' | 'signal' | 'spawn-error'): Partial<Outcome> => ({
  state: 'failed',
  exitKind,
  failure: { argv: ['secret-argv'], exitKind, code: 1, signal: null, tail: '' },
});
const tier = (outcomes: Outcome[], extra: Partial<TierResult> = {}): TierResult => ({
  level: 'turn-end',
  status: 'passed',
  outcomes,
  elapsedMs: 900,
  diagnostic: '',
  ...extra,
});
const fields = (r: TierResult, charged: string[] = [], charge?: any) =>
  record(aggregate(r, new Set(charged)), 'turn-end', {}, charge)?.fields;

test('a tiered pass reports the group time and the phases in declaration order', () => {
  const r = tier([
    outcome('build-secret', 100, 1000, { phases: 'build:9:1' }),
    { id: 'types-secret', state: 'cached', tail: '' },
    outcome('lint-secret', 100, 200, { phases: 'lint:1:1,other:2:0' }),
  ]);
  const got = fields(r);
  assert.equal(got?.status, 'passed');
  assert.equal(got?.exit_kind, 'exit');
  assert.equal(got?.duration_ms, 900);
  assert.equal(got?.phases, 'build:9:1,lint:1:1,other:2:0');
  assert.doesNotMatch(JSON.stringify(record(aggregate(r, new Set()))), /secret/);
});

test('a tiered failure is represented by the first charged command, else the first failed one', () => {
  const r = tier([outcome('a', 0, 9, broken('signal')), outcome('b', 0, 1, broken('spawn-error'))], {
    status: 'failed',
  });
  assert.equal(fields(r)?.exit_kind, 'signal');
  const charged = fields(r, ['b'], { charged: true, n: 2 });
  assert.equal(charged?.exit_kind, 'spawn-error');
  assert.equal(charged?.block_n, 2);
  assert.equal(fields(r, [], { charged: false, limit: 3 })?.block_limit, 3);
});

test('a tiered run keeps at most 32 phases over all commands', () => {
  const many = (name: string) => Array.from({ length: 20 }, (_, i) => `${name}:${i}:1`).join(',');
  const got = fields(
    tier([outcome('a', 0, 1, { phases: many('lint') }), outcome('b', 0, 1, { phases: many('test') })]),
  );
  const phases = String(got?.phases).split(',');
  assert.equal(phases.length, 32);
  assert.equal(phases[19], 'lint:19:1');
  assert.equal(phases[31], 'test:11:1');
});

test('only a level timeout after a command started reports an incomplete tiered run', () => {
  const ran = [outcome('a', 0, 5)];
  const timeout = fields(tier(ran, { status: 'incomplete', cause: 'deadline' }), [], { charged: true, n: 1 });
  assert.equal(timeout?.status, 'failed');
  assert.equal(timeout?.exit_kind, 'timeout');
  assert.equal(timeout?.duration_ms, 900);
  assert.equal(timeout?.block_n, 1);
  assert.equal(fields(tier([], { status: 'incomplete', cause: 'deadline', elapsedMs: undefined })), undefined);
  for (const cause of ['aborted', 'contended', 'unstable', 'base', 'path', 'state'] as const)
    assert.equal(fields(tier(ran, { status: 'incomplete', cause })), undefined, cause);
  assert.equal(fields(tier([], { status: 'skipped', elapsedMs: undefined })), undefined);
});

const FLAGGED = { labels: ['a.test.js', 'b.test.js'], values: {}, key: 'flagged:k' };

test('a flagged run is a passed run with flagged_files and no block field', () => {
  const r = record(passed({ status: 'flagged', flagged: FLAGGED }), 'turn-end', {}, { charged: true, n: 1 });
  assert.equal(r?.fields.status, 'passed');
  assert.equal(r?.fields.exit_kind, 'exit');
  assert.equal(r?.fields.flagged_files, 2);
  assert.ok(r && !('block_n' in r.fields) && !('block_limit' in r.fields));
});

test('a tiered flagged run keeps its items, a failed one reports none', () => {
  const flagged = aggregate(tier([outcome('lint', 100, 200)], { status: 'flagged', flagged: FLAGGED }), new Set());
  assert.equal(flagged.status, 'flagged');
  assert.deepEqual(flagged.flagged, FLAGGED);
  const broken = outcome('unit', 100, 200, { state: 'failed', exitKind: 'exit' });
  const failed = tier([broken], { status: 'failed', flagged: FLAGGED });
  assert.ok(!('flagged_files' in (fields(failed) ?? {})));
  assert.equal(fields(failed)?.status, 'failed');
});
