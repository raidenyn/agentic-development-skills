import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usageNotes } from './usage-notes.mts';
import type { Deps } from './conductor.types.mts';

const ISSUE = 'o/r#7';
const KEY = 'o/r#7 attempt 1';
const WT = '/work/wt';
const COMMON = '/work/r/.git';
const USAGE = `${COMMON}/agent-harness/usage`;
const GIT_DIR = `${COMMON}/worktrees/wt`;
const MARK = `${GIT_DIR}/agent-harness/conductor-run.json`;

const at = (hour: number) => Date.UTC(2026, 11, 30, hour);

interface Over {
  host?: string;
  agent?: string;
  model?: string;
  at?: number;
  output?: number;
  cost?: number;
}

const entry = (id: string, session: string, over: Over = {}) =>
  JSON.stringify({
    v: 1,
    id,
    at: over.at ?? at(11),
    host: over.host ?? 'claude-code',
    session,
    agent: over.agent ?? 'main',
    model: over.model ?? 'opus',
    input: 10,
    cacheRead: 20,
    cacheWrite: 30,
    output: over.output ?? 40,
    ...(over.cost === undefined ? {} : { costMicroUsd: over.cost }),
  });

const sessionJson = (session: string, worktree = WT, host = 'claude-code', transcript?: string) =>
  JSON.stringify({ v: 1, host, session, worktree, transcript });

const costState = (session: string, usd: number) =>
  JSON.stringify({ type: 'cost-state', sessionId: session, totalCostUSD: usd });

const laterResponse = JSON.stringify({
  type: 'assistant',
  message: { id: 'z', model: 'opus', usage: { input_tokens: 1, output_tokens: 1 } },
});

const enoent = () => Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });

/** A world of files by path; a folder lists the first path segments below it. */
function world(files: Record<string, string>, git = { code: 0, stdout: `${COMMON}\n${WT}\n${GIT_DIR}\n` }) {
  const reads: string[] = [];
  const deps = {
    git: async () => ({ ...git, stderr: git.code === 0 ? '' : 'fatal: not a repo', timedOut: false }),
    readFile: async (path: string) => {
      const text = files[path];
      if (text === undefined) throw enoent();
      return text;
    },
    readDir: async (path: string) => {
      reads.push(path);
      const names = Object.keys(files)
        .filter((f) => f.startsWith(`${path}/`))
        .map((f) => f.slice(path.length + 1).split('/')[0]!);
      if (names.length === 0) throw enoent();
      return [...new Set(names)];
    },
  } as Pick<Deps, 'git' | 'readFile' | 'readDir'>;
  return { deps, reads };
}

const run = (over: Partial<{ attempt: number; worktree: string; launchKey: string }> = {}) => ({
  issue: ISSUE,
  launchKey: KEY,
  attempt: 1,
  worktree: WT,
  ...over,
});

const mark = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ launchKey: KEY, phase: 'implement', phaseStartedAt: '2026-12-30T12:00:00Z', ...over });

const ledger = (name: string, file: string) => `${USAGE}/${name}/${file}`;

function fullWorld() {
  return {
    [MARK]: mark(),
    [ledger('claude-code-S', 'session.json')]: sessionJson('S', WT, 'claude-code', '/t/S.jsonl'),
    [ledger('claude-code-S', 'main.jsonl')]:
      `${entry('m1', 'S')}\n${entry('m2', 'S', { at: at(13), model: 'sonnet' })}\n`,
    [ledger('claude-code-S', 'a1.jsonl')]: `${entry('s1', 'S', { agent: 'a1', at: at(13) })}\n`,
    [ledger('claude-code-R', 'session.json')]: sessionJson('R', WT, 'claude-code', '/t/R.jsonl'),
    [ledger('claude-code-R', 'main.jsonl')]: `${entry('r1', 'R', { at: at(13) })}\n${entry('m1', 'R')}\n`,
    [ledger('claude-code-X', 'session.json')]: sessionJson('X', '/work/other'),
    [ledger('claude-code-X', 'main.jsonl')]: `${entry('x1', 'X', { output: 100000 })}\n`,
    '/t/S.jsonl': `${costState('S', 1)}\n${laterResponse}\n`,
    '/t/R.jsonl': `${costState('R', 0.23)}\n`,
  };
}

test('the thread, its subagent and a reviewer session; a session of another worktree is left out', async () => {
  const notes = await usageNotes(world(fullWorld()).deps, run());
  assert.deepEqual(notes, [
    'usage o/r#7: 400 tokens = fresh input 40 + cache read 80 + cache write 120 + output 160; subagents 100 (25%)',
    'usage o/r#7 by phase: plan 100; implement 300',
    'usage o/r#7 by model: opus 300; sonnet 100',
    'usage o/r#7 by host: claude-code 400 (transcript)',
    'usage o/r#7 native cost: claude-code $1.23 (partial)',
  ]);
});

test('a response held by two sessions counts once', async () => {
  const files = fullWorld();
  files[ledger('claude-code-R', 'main.jsonl')] = `${entry('m1', 'R')}\n`;
  const [total] = await usageNotes(world(files).deps, run());
  assert.match(total!, /: 300 tokens/);
});

const phaseLine = async (files: Record<string, string>, over = {}) =>
  (await usageNotes(world(files).deps, run(over))).find((n) => n.includes('by phase'));

test('phases follow the mark', async () => {
  assert.equal(
    await phaseLine(fullWorld(), { attempt: 2 }),
    'usage o/r#7 by phase: before implement 100; implement 300',
  );
  assert.equal(await phaseLine({ ...fullWorld(), [MARK]: mark({ phase: 'plan' }) }), 'usage o/r#7 by phase: plan 400');
  for (const broken of [mark({ phaseStartedAt: undefined }), mark({ launchKey: 'o/r#7 attempt 9' }), '{', undefined]) {
    const files = fullWorld() as Record<string, string>;
    if (broken === undefined) delete files[MARK];
    else files[MARK] = broken;
    assert.equal(await phaseLine(files), 'usage o/r#7 by phase: not recorded', String(broken));
  }
});

const costLine = async (files: Record<string, string>) =>
  (await usageNotes(world(files).deps, run())).find((n) => n.includes('native cost'));

const opencode = (entries: string[]) => ({
  [ledger('opencode-O', 'session.json')]: sessionJson('O', WT, 'opencode'),
  [ledger('opencode-O', 'main.jsonl')]: entries.join('\n'),
});

const costed = (id: string, cost?: number) => entry(id, 'O', { host: 'opencode', cost });

test('a transcript that cannot be read makes the cost partial', async () => {
  const files: Record<string, string> = fullWorld();
  delete files['/t/R.jsonl'];
  files['/t/S.jsonl'] = costState('S', 1);
  assert.equal(await costLine(files), 'usage o/r#7 native cost: claude-code $1.00 (partial)');
});

test('opencode cost is the sum of the entries, partial when one has none', async () => {
  assert.equal(
    await costLine(opencode([costed('a', 2302), costed('b', 2000)])),
    'usage o/r#7 native cost: opencode $0.0043',
  );
  assert.equal(
    await costLine(opencode([costed('a', 2302), costed('b')])),
    'usage o/r#7 native cost: opencode $0.0023 (partial)',
  );
});

test('a host without a cost is named beside one with a cost, and none at all says so', async () => {
  const claude = {
    [ledger('claude-code-S', 'session.json')]: sessionJson('S'),
    [ledger('claude-code-S', 'main.jsonl')]: entry('m1', 'S'),
  };
  assert.equal(
    await costLine({ ...claude, ...opencode([costed('a', 2302), costed('b', 2000)]) }),
    'usage o/r#7 native cost: claude-code none logged; opencode $0.0043',
  );
  assert.equal(await costLine(claude), 'usage o/r#7 native cost: none logged');
});

test('no ledger and no session of the worktree give one note', async () => {
  const none = ['usage o/r#7: none recorded'];
  assert.deepEqual(await usageNotes(world({}).deps, run()), none);
  const other = { [ledger('claude-code-X', 'session.json')]: sessionJson('X', '/work/other') };
  assert.deepEqual(await usageNotes(world(other).deps, run()), none);
});

test('a common git dir printed as .git is resolved against the worktree', async () => {
  const w = world({}, { code: 0, stdout: `.git\n${WT}\n${WT}/.git\n` });
  await usageNotes(w.deps, run());
  assert.deepEqual(w.reads, [`${WT}/.git/agent-harness/usage`]);
});

test('a git failure throws an error that names it', async () => {
  const w = world({}, { code: 128, stdout: '' });
  await assert.rejects(usageNotes(w.deps, run()), /git rev-parse.*fatal: not a repo/s);
});
