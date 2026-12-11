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
  runPhase?: string;
  attempt?: number;
  runThread?: string;
  assignee?: string;
  branch?: string;
  labels?: string[];
}

/** One `board.json` item in the shape the Ready filter reads, as `board-two-repos.json` holds it. */
function boardItem(over: Over = {}): object {
  const number = over.number ?? 1;
  const labels = over.labels ?? [];
  return {
    id: `PVTI_o-r-${number}`,
    type: 'ISSUE',
    isArchived: false,
    status: { name: over.status ?? 'Ready' },
    phase: { name: over.phase ?? 'Feature' },
    runPhase: over.runPhase === undefined ? null : { name: over.runPhase },
    attempt: over.attempt === undefined ? null : { number: over.attempt },
    runThread: over.runThread === undefined ? null : { text: over.runThread },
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
      assignees: {
        totalCount: over.assignee === undefined ? 0 : 1,
        nodes: over.assignee === undefined ? [] : [{ login: over.assignee }],
      },
      labels: { totalCount: labels.length, nodes: labels.map((name) => ({ name })) },
      blockedBy: { totalCount: 0, nodes: [] },
      linkedBranches:
        over.branch === undefined
          ? { totalCount: 0, nodes: [] }
          : { totalCount: 1, nodes: [{ ref: { name: over.branch } }] },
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

/** The text of one `text` fence with every key of `fill` replaced literally. */
function render(template: string, fill: Record<string, string>): string {
  return Object.entries(fill).reduce((text, [key, value]) => text.replaceAll(key, () => value), template);
}

/** The eight field lines of an instruction, in the order Start and Planning share them. */
const FIELD = /^(Issue|Launch key|Attempt|Branch|Board|Conductor thread|Review model|Review rounds): /;

/** The fill of both instructions, for `attempt` with its restart sentences `restart`. */
function instructionFill(attempt: string, restart: string): Record<string, string> {
  return {
    '<c>': '/',
    '<repo>': 'o/r',
    '<issue>': '47',
    '<attempt>': attempt,
    '<branch>': 'chore/47-x',
    '<board URL>': 'https://github.com/users/o/projects/5',
    '<conductor id>': 'conductor',
    '<model.review cell, or none>': 'a/b#high',
    '<reviewRounds>': '5',
    '<start review sentence>': ' Use a/b#high for review.',
    '<restart sentences>': restart,
  };
}

/** The field lines of one instruction text. */
function fieldLines(text: string): string[] {
  return text.split('\n').filter((line) => FIELD.test(line));
}

test("planning instruction field lines equal the start instruction's", async () => {
  const doc = await readFile(DOC, 'utf8');
  const start = render(fenceStartingWith(doc, '<c>openspec-ff-change', 'text'), instructionFill('1', ''));
  const planning = render(fenceStartingWith(doc, '<c>rfc-breakdown', 'text'), instructionFill('1', ''));
  assert.deepEqual(fieldLines(planning), fieldLines(start));

  const lines = planning.split('\n');
  assert.ok(lines[0]?.startsWith('/rfc-breakdown within /task-run'), lines[0]);
  assert.ok(lines[0]?.endsWith('confirmation of its conditions. Use a/b#high for review.'), lines[0]);
  assert.ok(!planning.includes('phase-done'), planning);
  assert.ok(!planning.includes('This is attempt'), planning);
  const load = lines.findIndex((line) => line.startsWith('Load the task-run skill'));
  assert.ok(load > 0, planning);
  assert.equal(
    lines[load],
    'Load the task-run skill before the first write: it checks the worktree and writes the run mark.',
  );
  assert.equal(lines[load - 1], '', 'the load sentence starts its own paragraph');

  const noReview = render(fenceStartingWith(doc, '<c>rfc-breakdown', 'text'), {
    ...instructionFill('1', ''),
    '<start review sentence>': '',
  });
  assert.ok(noReview.split('\n')[0]?.endsWith('confirmation of its conditions.'), noReview);
});

test('planning instruction for attempt 2', async () => {
  const doc = await readFile(DOC, 'utf8');
  const paragraph = render(fenceStartingWith(doc, "This is attempt <attempt>; the worktree's tasks folder", 'text'), {
    '<attempt>': '2',
  });
  const text = render(fenceStartingWith(doc, '<c>rfc-breakdown', 'text'), instructionFill('2', `${paragraph}\n\n`));
  assert.ok(text.includes('Attempt: 2'), text);
  assert.ok(text.includes('Launch key: o/r#47 attempt 2'), text);
  assert.ok(text.includes(paragraph), text);
  assert.ok(!text.includes('phase-done'), text);
  assert.ok(!text.includes('openspec/changes'), text);

  const preamble = doc.slice(doc.indexOf('## Instructions'), doc.indexOf('### Start'));
  assert.match(preamble, /`<restart sentences>` in the start instruction/);
});

/** The Collect fence then the Judge fence, as `careScript` joins the Care fences in `switch-care.test.mts`. */
async function judgeScript(): Promise<string> {
  const doc = await readFile(DOC, 'utf8');
  return [fenceStartingWith(doc, 'cat > <work>/reports\\.jq'), fenceStartingWith(doc, 'cat > <work>/judge\\.jq')].join(
    '\n',
  );
}

/** One `inbox-1.json` message: the report line Collect parses, from `sender` for `attempt`. */
function inbox(sender: string, attempt: number): string {
  return JSON.stringify([
    {
      type: 'user_message',
      senderThreadId: sender,
      messageId: 'm1',
      position: 1,
      updatedAt: '2026-12-02T00:00:00Z',
      text: `phase-done o/r#47 attempt=${attempt} phase=plan seq=1 head=${'a'.repeat(40)}`,
    },
  ]);
}

/** The six fixtures of `judge.test.mts` for one item `o/r#47` and one report of it. */
function judgeFiles(item: object, sender: string, attempt: number): Record<string, string> {
  return {
    'board.json': JSON.stringify([item]),
    'claims.json': JSON.stringify({ 'o/r#47': '2026-12-01T00:00:00Z' }),
    'filter.txt': 'o/r#47 skip taken:assignee\n',
    'stops.json': '[]',
    'unreadable.txt': '',
    'inbox-1.json': inbox(sender, attempt),
  };
}

/** Run the documented Collect and Judge fences on one report, and return its route, the first column. */
async function judgeRoute(item: object, sender: string, attempt: number): Promise<string> {
  const run = await runFence(
    await judgeScript(),
    { '<agent>': AGENT, '<conductor id>': 'conductor', '<trigger>': 'm0' },
    judgeFiles(item, sender, attempt),
  );
  try {
    assert.equal(run.code, 0, run.out);
    const judged = await readFile(path.join(run.dir, 'judged.tsv'), 'utf8');
    return judged.split('\n')[0]?.split('\t')[0] ?? '';
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

/** The claimed planning item `o/r#47`: Run phase plan, attempt 2, Run thread `t2`, branch `chore/47-x`. */
function planningItem(over: Over = {}): object {
  return boardItem({
    number: 47,
    phase: 'Planning',
    status: 'In progress',
    title: 'Run a Ready planning item',
    runPhase: 'plan',
    attempt: 2,
    runThread: 't2',
    assignee: AGENT,
    branch: 'chore/47-x',
    ...over,
  });
}

test('judge routes an item-run report report-only', async () => {
  const cases: Array<[string, object, string, number, string]> = [
    ['from the Run thread of the attempt', planningItem(), 't2', 2, 'report-only item-run'],
    ['from an earlier attempt', planningItem(), 't1', 1, 'report-only item-run'],
    ['from a blocked item', planningItem({ labels: ['blocked'] }), 't2', 2, 'report-only item-run'],
    ['from a Phase Feature copy', planningItem({ phase: 'Feature' }), 't2', 2, 'check'],
  ];
  for (const [name, item, sender, attempt, expected] of cases) {
    assert.equal(await judgeRoute(item, sender, attempt), expected, name);
  }
});

const SETTLE = "jq -r --arg phase '<Phase>'";

test('settle verdict', async () => {
  const doc = await readFile(DOC, 'utf8');
  const body = fenceStartingWith(doc, SETTLE);
  assert.ok(body.includes('settle-issue-<f>.json'), body);
  assert.ok(!body.includes('gh issue view'), body);

  const cases: Array<[string, string, string]> = [
    ['Planning', '{"state":"CLOSED","stateReason":"COMPLETED"}', 'item-closed COMPLETED'],
    ['Planning', '{"state":"CLOSED","stateReason":"NOT_PLANNED"}', 'item-closed NOT_PLANNED'],
    ['Planning', '{"state":"OPEN","stateReason":null}', 'none'],
    ['Feature', '{"state":"CLOSED","stateReason":"COMPLETED"}', 'none'],
  ];
  for (const [phase, issue, expected] of cases) {
    const run = await runFence(body, { '<Phase>': phase, '<f>': 'o-r-47' }, { 'settle-issue-o-r-47.json': issue });
    await rm(run.dir, { recursive: true, force: true });
    assert.equal(run.code, 0, `${phase} ${issue}: ${run.out}`);
    assert.equal(run.out.trim(), expected, `${phase} ${issue}`);
  }
});

const STUCK_FIRST = "grep -qxF '<repo>#<issue>' <work>/unreadable.txt";

test('stuck lets a report-only item-run line pass', async () => {
  const line = `phase-done o/r#47 attempt=2 phase=plan seq=1 head=${'a'.repeat(40)}`;
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), STUCK_FIRST),
    { '<repo>': 'o/r', '<issue>': '47' },
    {
      'unreadable.txt': '',
      'judged.tsv': `${['report-only item-run', 'o/r#47', 'm1', 't2', line, 'chore/47-x'].join('\t')}\n`,
    },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'judge');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

const RESUME = "jq -r --arg branch '<branch>'";

/** The resume phase fence, on one claimed Phase Planning item whose "Run phase" is `runPhase`. */
async function resumePhase(runPhase: string | null): Promise<FenceRun> {
  return runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), RESUME),
    { '<f>': 'o-r-47', '<branch>': 'chore/47-x' },
    {
      'restart-o-r-47.json': JSON.stringify([
        boardItem({
          number: 47,
          phase: 'Planning',
          status: 'In progress',
          title: 'Run a Ready planning item',
          runPhase: runPhase ?? undefined,
          attempt: 2,
          assignee: AGENT,
          branch: 'chore/47-x',
        }),
      ]),
      'prs-o-r-47.json': '[]',
    },
  );
}

test('resume phase of a Planning item is plan or stops', async () => {
  const cases: Array<[string | null, string]> = [
    ['plan', 'plan'],
    ['implement', 'stop an item run resumes only in plan, not implement'],
    [null, 'plan'],
  ];
  for (const [runPhase, expected] of cases) {
    const run = await resumePhase(runPhase);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), expected, `Run phase ${runPhase}`);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }
});

test('ready filter skips a claimed Planning item as not-ready', async () => {
  const run = await filter([
    boardItem({
      number: 47,
      phase: 'Planning',
      status: 'In progress',
      title: 'Run a Ready planning item',
      runPhase: 'plan',
      attempt: 2,
      assignee: AGENT,
      branch: 'chore/47-x',
    }),
  ]);
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(
    run.lines.split('\n').filter((line) => line !== ''),
    ['o/r#47 skip not-ready'],
  );
});

test('restart preconditions accept a planning item', async () => {
  const doc = await readFile(DOC, 'utf8');
  const start = doc.indexOf('### Restart preconditions');
  const end = doc.indexOf('### Restart writes', start);
  assert.ok(start >= 0 && end > start, 'missing the Restart preconditions section');
  const section = doc.slice(start, end);
  assert.match(section, /must not be `not-task`, `closed`, `plan-item` or `outline`/);
  assert.ok(!section.includes('`planning`'), section);
});
