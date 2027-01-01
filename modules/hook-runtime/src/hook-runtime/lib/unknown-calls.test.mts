import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOTICE_LIMIT, unknownNotice, unknownRecords, unknownReports } from './unknown-calls.mts';
import type { StartedCall } from './started-calls.types.mts';

const call = (id: string, extra: Partial<StartedCall> = {}): StartedCall => ({
  v: 1,
  id,
  agent: 'main',
  tool: 'Bash',
  kind: 'shell',
  input: 'make',
  at: 1000,
  ...extra,
});
const S = { host: 'codex', session: 'S' };
const NOW = 5000;
const runtimeOnly = () => false;

const HEAD_ONE =
  'hook-runtime: 1 tool call of this session had started when it was interrupted, and no result was recorded. Its outcome is unknown: it may have finished, failed, or still be running as a local process or a remote job.';
const TAIL_ONE =
  'Before you repeat it, check the state: running processes, changed files, job status, the pull request and its checks. If the conversation shows it as aborted, rejected or failed, that is not known either.';

test('two calls', () => {
  const calls = [
    call('a', { input: 'gh workflow run deploy.yml', at: Date.parse('2027-01-01T04:34:39.500Z') }),
    call('b', {
      tool: 'mcp__mail__send',
      kind: 'other',
      input: '{"to":"team"}',
      agent: 'a1',
      at: Date.parse('2027-01-01T04:35:02Z'),
    }),
  ];
  assert.equal(
    unknownNotice(calls),
    [
      'hook-runtime: 2 tool calls of this session had started when it was interrupted, and no result was recorded. Their outcome is unknown: each may have finished, failed, or still be running as a local process or a remote job.',
      '- Bash: gh workflow run deploy.yml (started 2027-01-01T04:34:39Z)',
      '- mcp__mail__send: {"to":"team"} (started 2027-01-01T04:35:02Z, subagent a1)',
      'Before you repeat one of them, check the state: running processes, changed files, job status, the pull request and its checks. If the conversation shows such a call as aborted, rejected or failed, that is not known either.',
    ].join('\n'),
  );
});

test('one call', () => {
  const notice = unknownNotice([call('a')])!;
  assert.ok(notice.startsWith(`${HEAD_ONE}\n`));
  assert.ok(notice.endsWith(`\n${TAIL_ONE}`));
});

test('twelve calls', () => {
  assert.equal(NOTICE_LIMIT, 10);
  const calls = (n: number) => Array.from({ length: n }, (_, i) => call(`c${i}`, { input: `cmd${i}`, at: i * 1000 }));
  const lines = unknownNotice(calls(12))!.split('\n');
  assert.equal(lines.length, 13);
  assert.ok(lines[1]!.includes('cmd2 '));
  assert.ok(lines[10]!.includes('cmd11 '));
  assert.equal(lines[11], '- and 2 earlier calls');
  assert.equal(unknownNotice(calls(11))!.split('\n')[11], '- and 1 earlier call');
  assert.equal(unknownNotice([]), null);
});

test('records', () => {
  const calls = [call('a', { agent: 'a1', input: 'secret-input' })];
  const [record] = unknownRecords(calls, S, runtimeOnly, NOW);
  assert.deepEqual(record, {
    name: 'harness.unknown_call',
    sessionId: 'S',
    agentId: 'a1',
    host: 'codex',
    timeMs: NOW,
    fields: { tool: 'Bash', kind: 'shell', age_ms: 4000, reported_by: 'runtime' },
  });
  assert.ok(!JSON.stringify(record).includes('secret-input'));
  assert.equal(unknownRecords(calls, S, () => true, NOW)[0]!.fields.reported_by, 'host');
  assert.equal(unknownRecords([call('b', { at: NOW + 1 })], S, runtimeOnly, NOW)[0]!.fields.age_ms, 0);
});

test('reports', () => {
  const calls = Array.from({ length: 33 }, (_, i) => call(`c${i}`));
  const reports = unknownReports(calls, S, runtimeOnly, { now: NOW, env: {} });
  assert.deepEqual(
    reports.map((r) => r.records.length),
    [32, 1],
  );
  assert.equal(reports[0]!.deadlineAt, NOW + 900);
  const budget = unknownReports(calls, S, runtimeOnly, { now: NOW, env: { AGENT_HARNESS_SEND_BUDGET_MS: '20000' } });
  assert.equal(budget[0]!.deadlineAt, NOW + 20000);
  assert.deepEqual(unknownReports([], S, runtimeOnly, { now: NOW, env: {} }), []);
});
