import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const AGENT = 'agent-bot';
const FILTER = 'cat > <work>/filter.jq';
const BRANCH = "jq -r '\\.\\[0\\] \\| \\(\\(\\.phase\\.name";

interface Over {
  phase?: string;
  status?: string;
  key?: string;
  author?: string;
  number?: number;
  title?: string;
}

/** One `board.json` item in the shape the Ready filter reads, as `board-two-repos.json` holds it. */
function boardItem(over: Over = {}): object {
  const number = over.number ?? 1;
  return {
    id: `PVTI_o-r-${number}`,
    type: 'ISSUE',
    isArchived: false,
    status: { name: over.status ?? 'Ready' },
    phase: { name: over.phase ?? 'Feature' },
    runPhase: null,
    attempt: null,
    runThread: null,
    content: {
      __typename: 'Issue',
      number,
      title: over.title ?? 'R1: add a greeting function',
      state: 'OPEN',
      closedAt: null,
      body: `${over.key ?? '<!-- task: scratch-rfc/m1-greeting/1 -->'}\nAdd a greeting function.`,
      repository: { nameWithOwner: 'o/r', owner: { login: 'o' } },
      milestone: { number: 1, state: 'OPEN' },
      author: { login: over.author ?? AGENT },
      assignees: { totalCount: 0, nodes: [] },
      labels: { totalCount: 0, nodes: [] },
      blockedBy: { totalCount: 0, nodes: [] },
      linkedBranches: { totalCount: 0, nodes: [] },
      closedByPullRequestsReferences: { totalCount: 0, nodes: [] },
      userContentEdits: { totalCount: 0, nodes: [] },
    },
  };
}

const REPOS = { 'o/r': { projectIds: ['p1'] } };

/** Run the documented Ready filter fence on `items`, and return what it published as `filter.txt`. */
async function filter(items: object[]): Promise<FenceRun & { lines: string }> {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), FILTER),
    { '<agent>': AGENT },
    {
      'board.json': JSON.stringify(items),
      'repos.json': JSON.stringify(REPOS),
    },
  );
  const lines = await readFile(path.join(run.dir, 'filter.txt'), 'utf8').catch(() => '');
  await rm(run.dir, { recursive: true, force: true });
  return { ...run, lines };
}

test('ready filter starts a planning item and skips outline, plan item, untrusted', async () => {
  const run = await filter([
    boardItem({ number: 1, phase: 'Planning' }),
    boardItem({ number: 2, phase: 'Outline' }),
    boardItem({ number: 3, key: '<!-- plan: unattended-task-runs/m4-planning-items -->' }),
    boardItem({ number: 4, phase: 'Planning', author: 'stranger' }),
  ]);
  assert.equal(run.code, 0);
  assert.deepEqual(
    run.lines.split('\n').filter((line) => line !== ''),
    ['o/r#1 start', 'o/r#2 skip outline', 'o/r#3 skip plan-item', 'o/r#4 skip untrusted'],
  );
});

/** Run the documented branch fence on one claimed item of `phase`, titled for `chore/47-…`. */
async function branch(phase: string): Promise<FenceRun> {
  return runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), BRANCH),
    { '<owner>': 'o', '<name>': 'r', '<issue>': '47', '<branch>': 'x' },
    {
      'claim-o-r-47.json': JSON.stringify([boardItem({ number: 47, phase, title: 'Run a Ready planning item' })]),
    },
  );
}

test('branch rule gives chore for Planning', async () => {
  const cases: Array<[string, string]> = [
    ['Planning', 'chore/47-run-a-ready-planning-item'],
    ['Spike', 'chore/47-run-a-ready-planning-item'],
    ['Feature', 'feat/47-run-a-ready-planning-item'],
  ];
  for (const [phase, expected] of cases) {
    const run = await branch(phase);
    await rm(run.dir, { recursive: true, force: true });
    assert.equal(run.code, 0, `branch fence for Phase ${phase} failed: ${run.out}`);
    assert.equal(run.out, `${expected}\n`, `branch for Phase ${phase}`);
  }
});
