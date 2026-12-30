import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../../../../tests/support/temp.mts';
import type { TempDir } from '../../../../../tests/support/temp.mts';
import { setGitLookup } from '../../../api/lib/state.mts';
import { parseLedger } from '../../../api/lib/usage.mts';
import { claudeUsage } from './claude-usage.mts';
import { usageRoot } from './usage-ledger.mts';

const line = (id: string): string =>
  `${JSON.stringify({
    type: 'assistant',
    sessionId: 'S',
    timestamp: '2026-12-30T10:00:00.000Z',
    message: { id, model: 'm', usage: { input_tokens: 1, output_tokens: 2 } },
  })}\n`;

type Reports = { records: { agentId: string }[]; deadlineAt: number }[];

interface World {
  repo: TempDir;
  logs: TempDir;
  transcript: string;
  subagent(agent: string, ...ids: string[]): string;
  ids(agent: string): string[];
  run(payload: Record<string, unknown>, agentId?: string, now?: () => number): Reports;
  cleanup(): Promise<void>;
}

async function world(): Promise<World> {
  const repo = await fakeRepo();
  const logs = await tempDir();
  const transcript = join(logs.dir, 'S.jsonl');
  writeFileSync(transcript, line('m1'));
  mkdirSync(join(logs.dir, 'S', 'subagents'), { recursive: true });
  return {
    repo,
    logs,
    transcript,
    subagent: (agent, ...ids) => {
      const file = join(logs.dir, 'S', 'subagents', `agent-${agent}.jsonl`);
      writeFileSync(file, ids.map(line).join(''));
      return file;
    },
    ids: (agent) => {
      try {
        const file = join(usageRoot(repo.dir), 'claude-code-S', `${agent}.jsonl`);
        return parseLedger(readFileSync(file, 'utf8')).map((e) => e.id);
      } catch {
        return [];
      }
    },
    run: (payload, agentId = 'main', now = () => 1000) =>
      claudeUsage({ payload, repoRoot: repo.dir, sessionId: 'S', agentId, now, env: {} }),
    cleanup: async () => {
      await repo.cleanup();
      await logs.cleanup();
    },
  };
}

const stop = (w: World, extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'Stop',
  transcript_path: w.transcript,
  ...extra,
});

test('Stop records main, claims the session and reports once', async () => {
  const w = await world();
  try {
    const reports = w.run(stop(w));
    assert.equal(reports.length, 1);
    assert.deepEqual(w.ids('main'), ['m1']);
    const session = JSON.parse(readFileSync(join(usageRoot(w.repo.dir), 'claude-code-S', 'session.json'), 'utf8'));
    assert.equal(session.transcript, w.transcript);
    assert.deepEqual(w.run(stop(w)), []);
  } finally {
    await w.cleanup();
  }
});

test('SubagentStop records the subagent and claims no session', async () => {
  const w = await world();
  try {
    const file = w.subagent('a1', 'm2');
    const reports = w.run({ hook_event_name: 'SubagentStop', agent_id: 'a1', agent_transcript_path: file }, 'a1');
    assert.equal(reports[0]?.records[0]?.agentId, 'a1');
    assert.deepEqual(w.ids('a1'), ['m2']);
    assert.throws(() => statSync(join(usageRoot(w.repo.dir), 'claude-code-S', 'session.json')));
  } finally {
    await w.cleanup();
  }
});

test('Stop records the subagents that are not running', async () => {
  const w = await world();
  try {
    w.subagent('a2', 'm2');
    w.subagent('a3', 'm3');
    const background_tasks = [{ id: 'a3', type: 'subagent', status: 'running' }];
    w.run(stop(w, { background_tasks }));
    assert.deepEqual(w.ids('a2'), ['m2']);
    assert.deepEqual(w.ids('a3'), []);
  } finally {
    await w.cleanup();
  }
});

test('a subagent file no newer than its ledger is not read', async () => {
  const w = await world();
  try {
    const file = w.subagent('a1', 'm2');
    w.run(stop(w));
    // A whole second, which both file times hold exactly.
    const at = new Date('2026-12-30T12:00:00Z');
    w.subagent('a1', 'm2', 'm3');
    utimesSync(join(usageRoot(w.repo.dir), 'claude-code-S', 'a1.jsonl'), at, at);
    utimesSync(file, at, at);
    w.run(stop(w));
    assert.deepEqual(w.ids('a1'), ['m2']);
  } finally {
    await w.cleanup();
  }
});

test('a transcript that cannot be read records nothing', async () => {
  const w = await world();
  try {
    assert.deepEqual(w.run(stop(w, { transcript_path: join(w.logs.dir, 'gone.jsonl') })), []);
    assert.deepEqual(w.run({ hook_event_name: 'Stop' }), []);
    assert.deepEqual(w.run(stop(w, { transcript_path: w.logs.dir })), []);
    assert.throws(() => statSync(usageRoot(w.repo.dir)), 'no ledger folder for a turn with nothing to read');
  } finally {
    await w.cleanup();
  }
});

const manySubagents = (w: World, count: number) => {
  for (let i = 0; i < count; i++) w.subagent(`s${i}`, `n${i}`);
};

test('the deadline starts after every transcript is read, so a slow scan drops no record', async () => {
  const w = await world();
  try {
    manySubagents(w, 3);
    let time = 0;
    const [report, ...rest] = w.run(stop(w), 'main', () => (time += 5000));
    assert.deepEqual([time, rest.length, report?.records.length], [5000, 0, 4]);
    assert.equal(report?.records[0]?.agentId, 'main');
    assert.equal(report?.deadlineAt, 5900);
  } finally {
    await w.cleanup();
  }
});

test('more records than one send holds are split into reports', async () => {
  const w = await world();
  try {
    manySubagents(w, 40);
    const reports = w.run(stop(w));
    assert.deepEqual(
      reports.map((r) => r.records.length),
      [32, 9],
    );
  } finally {
    await w.cleanup();
  }
});

test('one turn end looks the ledger folder up once, however many subagents it has', async () => {
  const w = await world();
  try {
    let lookups = 0;
    const restore = setGitLookup({
      gitCommonDir: (root) => {
        lookups++;
        return join(root, '.git');
      },
    });
    try {
      manySubagents(w, 5);
      w.run(stop(w));
      w.run(stop(w));
    } finally {
      restore();
    }
    assert.equal(lookups, 1);
  } finally {
    await w.cleanup();
  }
});
