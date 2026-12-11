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

/** The text of one `text` fence with every key of `fill` replaced literally. */
function render(template: string, fill: Record<string, string>): string {
  return Object.entries(fill).reduce((text, [key, value]) => text.replaceAll(key, () => value), template);
}

/** The eight field lines of an instruction, in the order Start and Close share them. */
const FIELD = /^(Issue|Launch key|Attempt|Branch|Board|Conductor thread|Review model|Review rounds): /;

/** The fill of the start and close instructions, for `attempt` with its restart sentences `restart`. */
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

test("close instruction field lines equal the start instruction's", async () => {
  const doc = await readFile(DOC, 'utf8');
  const start = render(fenceStartingWith(doc, '<c>openspec-ff-change', 'text'), instructionFill('1', ''));
  const close = render(fenceStartingWith(doc, '<c>milestone-breakdown', 'text'), instructionFill('1', ''));
  assert.deepEqual(fieldLines(close), fieldLines(start));

  const lines = close.split('\n');
  assert.ok(lines[0]?.startsWith('/milestone-breakdown within /task-run'), lines[0]);
  const closing = "close nothing before the owner's yes in this thread.";
  assert.ok(lines[0]?.endsWith(closing), lines[0]);
  assert.ok(!close.includes('phase-done'), close);
  assert.ok(!close.includes('This is attempt'), close);
  // The close fence has no `<start review sentence>` placeholder, so a render can never add one.
  assert.ok(!close.includes('for review'), close);
});

test('close instruction for attempt 2', async () => {
  const doc = await readFile(DOC, 'utf8');
  const paragraph = render(
    fenceStartingWith(
      doc,
      "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore",
      'text',
    ),
    { '<attempt>': '2' },
  );
  assert.ok(
    paragraph.includes(
      "A closing entry already in the plan item's body counts as the owner's yes only as task-run says.",
    ),
    paragraph,
  );
  const text = render(
    fenceStartingWith(doc, '<c>milestone-breakdown', 'text'),
    instructionFill('2', `${paragraph}\n\n`),
  );
  assert.ok(text.includes('Attempt: 2'), text);
  assert.ok(text.includes('Launch key: o/r#47 attempt 2'), text);
  assert.ok(text.includes(paragraph), text);
  assert.ok(!text.includes('phase-done'), text);
});

/** The Collect fence then the Judge fence, as `careScript` joins the Care fences in `switch-care.test.mts`. */
async function judgeScript(): Promise<string> {
  const doc = await readFile(DOC, 'utf8');
  return [fenceStartingWith(doc, 'cat > <work>/reports\\.jq'), fenceStartingWith(doc, 'cat > <work>/judge\\.jq')].join(
    '\n',
  );
}

/** One `inbox-1.json` message: the report line Collect parses, from `sender` for `attempt` of `issue`. */
function inbox(issue: number, sender: string, attempt: number): string {
  return JSON.stringify([
    {
      type: 'user_message',
      senderThreadId: sender,
      messageId: 'm1',
      position: 1,
      updatedAt: '2026-12-02T00:00:00Z',
      text: `phase-done o/r#${issue} attempt=${attempt} phase=plan seq=1 head=${'a'.repeat(40)}`,
    },
  ]);
}

/** The six fixtures of `judge.test.mts` for one item `o/r#<issue>` and one report of it. */
function judgeFiles(issue: number, item: object, sender: string, attempt: number): Record<string, string> {
  return {
    'board.json': JSON.stringify([item]),
    'claims.json': JSON.stringify({ [`o/r#${issue}`]: '2026-12-01T00:00:00Z' }),
    'filter.txt': `o/r#${issue} skip taken:assignee\n`,
    'stops.json': '[]',
    'unreadable.txt': '',
    'inbox-1.json': inbox(issue, sender, attempt),
  };
}

/** Run the documented Collect and Judge fences on one report, and return its route, the first column. */
async function judgeRoute(issue: number, item: object, sender: string, attempt: number): Promise<string> {
  const run = await runFence(
    await judgeScript(),
    { '<agent>': AGENT, '<conductor id>': 'conductor', '<trigger>': 'm0' },
    judgeFiles(issue, item, sender, attempt),
  );
  try {
    assert.equal(run.code, 0, run.out);
    const judged = await readFile(path.join(run.dir, 'judged.tsv'), 'utf8');
    return judged.split('\n')[0]?.split('\t')[0] ?? '';
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

/** The claimed plan item `o/r#1`: no Phase, Run phase plan, attempt 1, Run thread `t1`, branch `chore/1-x`. */
function claimedPlanItem(over: Over = {}): object {
  return boardItem({
    number: 1,
    noPhase: true,
    body: PLAN,
    status: 'In progress',
    title: 'Plan: M1 greeting',
    runPhase: 'plan',
    attempt: 1,
    runThread: 't1',
    assignee: AGENT,
    branch: 'chore/1-x',
    ...over,
  });
}

test('judge routes a plan item report report-only', async () => {
  const cases: Array<[string, object, number, string]> = [
    ['from the Run thread of the attempt', claimedPlanItem(), 1, 'report-only item-run'],
    ['from an earlier attempt', claimedPlanItem({ attempt: 2 }), 1, 'report-only item-run'],
    ['from a blocked item', claimedPlanItem({ labels: ['blocked'] }), 1, 'report-only item-run'],
  ];
  for (const [name, item, attempt, expected] of cases) {
    assert.equal(await judgeRoute(1, item, 't1', attempt), expected, name);
  }
});

const SETTLE_KIND = "jq -r --arg r '<repo>' --argjson n <issue>";
const SETTLE = "jq -r --arg phase '<Phase>'";

/** Run the documented Settle kind fence on one board item `o/r#<issue>`. */
async function settleKind(over: Over): Promise<FenceRun> {
  const number = over.number ?? 1;
  return runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), SETTLE_KIND),
    { '<repo>': 'o/r', '<issue>': String(number) },
    { 'board.json': JSON.stringify([boardItem({ number, ...over })]) },
  );
}

test('settle kind and verdict', async () => {
  const cases: Array<[string, Over, string]> = [
    ['a plan item with no Phase', { noPhase: true, body: PLAN }, 'Planning'],
    ['a Phase Planning item', { phase: 'Planning' }, 'Planning'],
    ['a Phase Feature item', { phase: 'Feature' }, 'Feature'],
    ['no Phase and no body', { noPhase: true, body: '' }, ''],
  ];
  for (const [name, over, expected] of cases) {
    const run = await settleKind(over);
    try {
      assert.equal(run.code, 0, `${name}: ${run.out}`);
      assert.equal(run.out.trim(), expected, name);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }
});

test('settle verdict for Planning', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), SETTLE),
    { '<Phase>': 'Planning', '<f>': 'o-r-1' },
    { 'settle-issue-o-r-1.json': '{"state":"CLOSED","stateReason":"COMPLETED"}' },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'item-closed COMPLETED');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

const RESUME = "jq -r --arg branch '<branch>'";

/** The resume phase fence, on one claimed plan item `o/r#1` whose "Run phase" is `runPhase`. */
async function resumePhase(runPhase: string | null): Promise<FenceRun> {
  return runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), RESUME),
    { '<f>': 'o-r-1', '<branch>': 'chore/1-x' },
    {
      'restart-o-r-1.json': JSON.stringify([
        boardItem({
          number: 1,
          noPhase: true,
          body: PLAN,
          status: 'In progress',
          title: 'Plan: M1 greeting',
          runPhase: runPhase ?? undefined,
          attempt: 2,
          assignee: AGENT,
          branch: 'chore/1-x',
        }),
      ]),
      'prs-o-r-1.json': '[]',
    },
  );
}

test('resume phase of a plan item', async () => {
  const cases: Array<[string | null, string]> = [
    ['plan', 'plan'],
    [null, 'plan'],
    ['implement', 'stop an item run resumes only in plan, not implement'],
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

test('resume phase without content', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), RESUME),
    { '<f>': 'o-r-1', '<branch>': 'chore/1-x' },
    {
      'restart-o-r-1.json': JSON.stringify([{ runPhase: { name: 'plan' } }]),
      'prs-o-r-1.json': '[]',
    },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'plan');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('restart preconditions list', async () => {
  const doc = await readFile(DOC, 'utf8');
  const start = doc.indexOf('### Restart preconditions');
  const end = doc.indexOf('### Restart writes', start);
  assert.ok(start >= 0 && end > start, 'missing the Restart preconditions section');
  const section = doc.slice(start, end);
  assert.match(section, /must not be `not-task`, `closed` or `outline`/);
  assert.ok(!section.includes('plan-item'), section);
});
