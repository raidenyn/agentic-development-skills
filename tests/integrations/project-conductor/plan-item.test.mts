import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const AGENT = 'agent-bot';
const FILTER = 'cat > <work>/filter.jq';
const REPAIR = 'cat > <work>/repair-scope.jq';
const BRANCH = "jq -r '\\.\\[0\\] \\| \\(\\(\\.phase\\.name";
const PLAN = '<!-- plan: scratch-rfc/m1-greeting -->';

interface Over {
  phase?: string;
  noPhase?: boolean;
  status?: string;
  key?: string;
  body?: string;
  author?: string;
  number?: number;
  title?: string;
  runPhase?: string;
  attempt?: number;
  runThread?: string;
  assignee?: string;
  branch?: string;
  labels?: string[];
  blockers?: Array<{ state: string }>;
  noContent?: boolean;
}

/** The assignees list of one item, holding `login` when the case names one. */
function assignees(login?: string): object {
  return login === undefined ? { totalCount: 0, nodes: [] } : { totalCount: 1, nodes: [{ login }] };
}

/** The labels list of one item. */
function labelNodes(names: string[]): object {
  return { totalCount: names.length, nodes: names.map((name) => ({ name })) };
}

/** The blockedBy list of one item. */
function blockedBy(blockers: Array<{ state: string }>): object {
  return { totalCount: blockers.length, nodes: blockers };
}

/** The linkedBranches list of one item, holding `branch` when the case names one. */
function linkedBranches(branch?: string): object {
  return branch === undefined ? { totalCount: 0, nodes: [] } : { totalCount: 1, nodes: [{ ref: { name: branch } }] };
}

/** The body of one item: the case's whole body, else its key line and a summary. */
function body(over: Over): string {
  return over.body ?? `${over.key ?? '<!-- task: scratch-rfc/m1-greeting/1 -->'}\nAdd a greeting function.`;
}

/** The `content` of one issue item, in the shape the Ready filter reads. */
function itemContent(over: Over, number: number): object {
  return {
    __typename: 'Issue',
    number,
    title: over.title ?? 'R1: add a greeting function',
    state: 'OPEN',
    closedAt: null,
    body: body(over),
    repository: { nameWithOwner: 'o/r', owner: { login: 'o' } },
    milestone: { number: 1, state: 'OPEN' },
    author: { login: over.author ?? AGENT },
    assignees: assignees(over.assignee),
    labels: labelNodes(over.labels ?? []),
    blockedBy: blockedBy(over.blockers ?? []),
    linkedBranches: linkedBranches(over.branch),
    closedByPullRequestsReferences: { totalCount: 0, nodes: [] },
    userContentEdits: { totalCount: 0, nodes: [] },
  };
}

/** One `board.json` item in the shape the Ready filter reads, as `board-two-repos.json` holds it. */
function boardItem(over: Over = {}): object {
  const number = over.number ?? 1;
  return {
    id: `PVTI_o-r-${number}`,
    type: 'ISSUE',
    isArchived: false,
    status: { name: over.status ?? 'Ready' },
    phase: over.noPhase ? null : { name: over.phase ?? 'Feature' },
    runPhase: over.runPhase === undefined ? null : { name: over.runPhase },
    attempt: over.attempt === undefined ? null : { number: over.attempt },
    runThread: over.runThread === undefined ? null : { text: over.runThread },
    content: over.noContent ? null : itemContent(over, number),
  };
}

const REPOS = { 'o/r': { projectIds: ['p1'] } };

/** The non-empty lines of one printed list. */
function printed(lines: string): string[] {
  return lines.split('\n').filter((line) => line !== '');
}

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

test('ready filter starts a plan item', async () => {
  const run = await filter([
    boardItem({ number: 1, noPhase: true, body: PLAN }),
    boardItem({ number: 2, noPhase: true, body: PLAN, author: 'stranger' }),
    boardItem({ number: 3, noPhase: true, body: PLAN, status: 'Backlog' }),
    boardItem({ number: 4, noPhase: true, body: PLAN, blockers: [{ state: 'OPEN' }] }),
    boardItem({ number: 5, phase: 'Outline', body: PLAN }),
    boardItem({ number: 7, noPhase: true, body: `${PLAN}\r\nplan` }),
  ]);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(printed(run.lines), [
    'o/r#1 start',
    'o/r#2 skip untrusted',
    'o/r#3 skip not-ready',
    'o/r#4 skip blocker-open',
    'o/r#5 skip outline',
    'o/r#7 start',
  ]);
});

test('ready filter keeps a keyless issue not-task', async () => {
  const run = await filter([boardItem({ body: 'no key here' })]);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(printed(run.lines), ['o/r#1 skip not-task']);
});

/** Run the documented Repair scope fence on `items`, and return what it published as `repair-scope.txt`. */
async function repairScope(items: object[]): Promise<FenceRun & { lines: string }> {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), REPAIR),
    { '<agent>': AGENT },
    { 'board.json': JSON.stringify(items) },
  );
  const lines = await readFile(path.join(run.dir, 'repair-scope.txt'), 'utf8').catch(() => '');
  await rm(run.dir, { recursive: true, force: true });
  return { ...run, lines };
}

test('repair scope takes a plan item', async () => {
  const run = await repairScope([
    boardItem({ number: 1, noPhase: true, body: PLAN, assignee: AGENT, runThread: 't1' }),
    boardItem({ number: 2, noPhase: true, body: PLAN, assignee: AGENT, labels: ['blocked'] }),
  ]);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(printed(run.lines), ['o/r#1 repair', 'o/r#2 skip blocked']);
});

test('repair scope leaves a keyless issue', async () => {
  const run = await repairScope([boardItem({ body: 'no key here', assignee: AGENT })]);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(printed(run.lines), []);
});

/** Run the documented branch fence on one claimed item `o/r#<n>`. */
async function branch(over: Over): Promise<FenceRun> {
  const number = over.number ?? 47;
  return runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), BRANCH),
    { '<owner>': 'o', '<name>': 'r', '<issue>': String(number), '<branch>': 'x' },
    {
      [`claim-o-r-${number}.json`]: JSON.stringify([boardItem({ number, ...over })]),
    },
  );
}

test('branch rule gives chore for a plan item', async () => {
  const run = await branch({ noPhase: true, body: PLAN, number: 30, title: 'Plan: M3 PR care and recovery' });
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out, 'chore/30-plan-m3-pr-care-and-recovery\n');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('branch rule keeps feat for an empty body', async () => {
  const run = await branch({ body: '', number: 15, title: 'R1: add a greeting function' });
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out, 'feat/15-r1-add-a-greeting-function\n');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});
