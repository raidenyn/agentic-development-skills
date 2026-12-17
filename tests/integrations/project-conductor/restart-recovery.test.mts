import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, type GhAnswer, fenceStartingWith, runFence } from '../../support/doc-fence.mts';
import { linkedWorktree, tempRepo } from '../../support/temp.mts';

const F = 'o-n-1';
const BRANCH = 'feat/x';

/** One pull request of `prs-<f>.json`, in the fields the resume phase fence reads. */
function pr(number: number, state: string, isCrossRepository = false): Record<string, unknown> {
  return { number, state, isCrossRepository };
}

/** The resume phase fence, with `restart-<f>.json` naming "Run phase" `phase` and `prs-<f>.json` holding `prs`. */
async function resumePhase(phase: string | null, prs: unknown[], branch = BRANCH): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "jq -r --arg branch '<branch>'");
  return runFence(
    script,
    { '<f>': F, '<branch>': branch },
    {
      [`restart-${F}.json`]: JSON.stringify([{ runPhase: phase === null ? null : { name: phase } }]),
      [`prs-${F}.json`]: JSON.stringify(prs),
    },
  );
}

interface ResumeCase {
  name: string;
  phase: string | null;
  prs: unknown[];
  branch?: string;
  out: string;
}

const resumeCases: ResumeCase[] = [
  { name: 'a null Run phase plans again', phase: null, prs: [], out: 'plan' },
  { name: 'a plan Run phase plans again', phase: 'plan', prs: [pr(5, 'OPEN')], out: 'plan' },
  { name: 'implement without a pull request', phase: 'implement', prs: [], out: 'implement' },
  { name: 'implement with an open pull request', phase: 'implement', prs: [pr(5, 'OPEN')], out: 'implement' },
  {
    name: 'care with one open and one closed pull request',
    phase: 'care',
    prs: [pr(5, 'OPEN'), pr(6, 'CLOSED')],
    out: 'care',
  },
  {
    name: 'implement with only a closed pull request',
    phase: 'implement',
    prs: [pr(5, 'CLOSED')],
    out: 'stop no pull request of feat/x is open: #5 closed',
  },
  {
    name: 'care with only a merged pull request',
    phase: 'care',
    prs: [pr(5, 'MERGED')],
    out: 'stop no pull request of feat/x is open: #5 merged',
  },
  {
    name: 'care with only a cross-repository open pull request',
    phase: 'care',
    prs: [pr(9, 'OPEN', true)],
    out: 'stop Run phase is care, but feat/x has no pull request',
  },
  {
    name: 'implement without a claimed branch',
    phase: 'implement',
    prs: [],
    branch: '',
    out: 'stop Run phase is implement, but the item has no claimed branch',
  },
  { name: 'closeout cannot be resumed', phase: 'closeout', prs: [], out: 'stop Run phase closeout cannot be resumed' },
];

for (const c of resumeCases) {
  test(`resume phase fence: ${c.name}`, async () => {
    const run = await resumePhase(c.phase, c.prs, c.branch);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** A git tree answer's tree paths, one per line. */
function tree(paths: string[]): string {
  return paths.length === 0 ? '' : `${paths.join('\n')}\n`;
}

/** The folders fence, with the two tree lists the head read saves. */
async function folders(base: string[], head: string[]): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), 'for s in base head; do');
  return runFence(script, { '<f>': F }, { [`tree-base-${F}.txt`]: tree(base), [`tree-head-${F}.txt`]: tree(head) });
}

interface FolderCase {
  name: string;
  base: string[];
  head: string[];
  out: string;
}

const folderCases: FolderCase[] = [
  {
    name: 'a folder added at the head, its specs subfolder left out',
    base: [],
    head: ['openspec/changes/add-widget', 'openspec/changes/add-widget/specs'],
    out: 'add-widget',
  },
  {
    name: 'an archived folder added at the head, both trees holding another archived folder',
    base: ['openspec/changes/archive/2026-01-01-old'],
    head: ['openspec/changes/archive/2026-01-01-old', 'openspec/changes/archive/2026-12-06-add-widget'],
    out: 'archive/2026-12-06-add-widget',
  },
  {
    name: 'two folders added at the head, sorted',
    base: [],
    head: ['openspec/changes/fix-gadget', 'openspec/changes/add-widget'],
    out: 'add-widget\nfix-gadget',
  },
  { name: 'no folder added at the head', base: [], head: [], out: '' },
];

for (const c of folderCases) {
  test(`folders fence: ${c.name}`, async () => {
    const run = await folders(c.base, c.head);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The names fence: `<change>` and `<change folder>` of one folder line. */
async function names(folderLine: string): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "printf '%s\\\\n' '<folder line>'");
  return runFence(script, { '<folder line>': folderLine, '<change>': 'x', '<change folder>': 'x' }, {});
}

const nameCases: Array<[string, string[]]> = [
  ['add-widget', ['add-widget', 'openspec/changes/add-widget/']],
  ['archive/2026-12-06-add-widget', ['add-widget', 'openspec/changes/archive/2026-12-06-add-widget/']],
];

for (const [folderLine, out] of nameCases) {
  test(`names fence: ${folderLine}`, async () => {
    const run = await names(folderLine);
    try {
      assert.equal(run.code, 0, run.out);
      assert.deepEqual(run.out.trim().split('\n'), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The Apply template, with `fill` replaced literally. */
function render(template: string, fill: Record<string, string>): string {
  return Object.entries(fill).reduce((text, [key, value]) => text.replaceAll(key, () => value), template);
}

const applyCases: Array<[string, string, string]> = [
  ['add-widget', 'add-widget', 'openspec/changes/add-widget/'],
  ['archive/2026-12-06-add-widget', 'add-widget', 'openspec/changes/archive/2026-12-06-add-widget/'],
];

for (const [folderLine, change, changeFolder] of applyCases) {
  test(`the apply instruction names the filled change folder: ${folderLine}`, async () => {
    const template = fenceStartingWith(await readFile(DOC, 'utf8'), '<c>openspec-apply-change', 'text');
    const lines = render(template, {
      '<c>': '$',
      '<change>': change,
      '<change folder>': changeFolder,
      '<apply review sentence>': '',
    }).split('\n');
    assert.equal(lines[0], `$openspec-apply-change ${change} within $task-run`);
    assert.ok(lines.includes(`Change folder: ${changeFolder}`), lines.join('\n'));
  });
}

/** The restart comment of attempt 2, old thread `thread-1`, reason `stuck`, with its fourth line. */
const RESTART_BODY = 'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: thread-1\nReason: stuck\n';

/** The restart comment fence, filled for `<f>`, attempt 2, old thread `thread-1` and reason `stuck`. */
async function restartComment(): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "printf 'Run restarted by the conductor.");
  return runFence(
    script,
    {
      '<f>': F,
      '<n>': '2',
      '<old thread, or none>': 'thread-1',
      '<reason>': 'stuck',
      '<repo>': 'o/r',
      '<issue>': '1',
    },
    {},
  );
}

test('the restart comment holds its reason', async () => {
  const run = await restartComment();
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(await readFile(path.join(run.dir, `restart-${F}.md`), 'utf8'), RESTART_BODY);
    assert.deepEqual(run.ghCalls, [`issue comment 1 --repo o/r --body-file ${path.join(run.dir, `restart-${F}.md`)}`]);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('the old thread fence reads the restart comment with its reason', async () => {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), `jq -r --arg n "<n>" 'first`);
  const run = await runFence(
    script,
    { '<n>': '2', '<old thread>': 'thread-1' },
    { 'restart-comments.json': JSON.stringify([{ body: RESTART_BODY }]) },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'thread-1');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

/** The text of one numbered write, from its line to the line of the next write. */
function writeSection(doc: string, first: string, next: string): string {
  const start = doc.indexOf(first);
  const end = doc.indexOf(next, start + first.length);
  assert.ok(start >= 0 && end > start, `missing ${first} or ${next}`);
  return doc.slice(start, end);
}

test('write 10 decides reuse before it reads the branch head', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '10. **Branch.**', '11. **Thread.**');
  const reuse = section.indexOf('write 11 reuses it');
  const head = section.indexOf('gh api repos/<repo>/git/ref/heads/<branch>');
  assert.ok(reuse >= 0, section);
  assert.ok(head > reuse, `the reuse check comes before the head read:\n${section}`);
});

test('write 11 checks the existing worktree holds the launch head', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '11. **Thread.**', '12. **"Run thread"**');
  assert.match(section, /git -C <worktree path> merge-base --is-ancestor <head> HEAD/);
  assert.ok(section.includes('git -C <worktree path> pull --ff-only origin <branch>'), section);
});

const G = 'o-r-7';
const LAUNCH_KEY = 'o/r#7 attempt 1';

interface RunThreadOptions {
  key?: string;
  linked?: number;
  linkedCount?: number;
  names?: string[];
}

/** The board item the Repair fence reads `linkedBranches` from. */
function runThreadBoard(options: RunThreadOptions): unknown[] {
  const names = (options.names ?? []).slice(0, options.linkedCount ?? 0);
  return [
    {
      isArchived: false,
      content: {
        __typename: 'Issue',
        number: 7,
        state: 'OPEN',
        repository: { nameWithOwner: 'o/r' },
        linkedBranches: { totalCount: options.linked ?? 0, nodes: names.map((name) => ({ ref: { name } })) },
      },
    },
  ];
}

/** The "Run thread" fence, on one saved `t3_thread_read` answer of the thread `thread-1`. */
async function runThreadFence(answer: unknown, options: RunThreadOptions = {}): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "jq -r --arg id '<run thread>'");
  return runFence(
    script,
    {
      '<run thread>': 'thread-1',
      '<launch key>': options.key ?? LAUNCH_KEY,
      '<repo>': 'o/r',
      '<issue>': '7',
      '<f>': G,
    },
    {
      [`run-thread-${G}.json`]: JSON.stringify(answer),
      'board.json': JSON.stringify(runThreadBoard(options)),
    },
  );
}

const runThreadCases: Array<[string, unknown, string, RunThreadOptions?]> = [
  ['live, its title is the launch key', { thread: { title: LAUNCH_KEY, archived: false } }, 'ok'],
  ['missing', { error: 'thread_not_found' }, 'dead Run thread thread-1 is missing'],
  [
    'archived, its title is the launch key',
    { thread: { title: LAUNCH_KEY, archived: true } },
    'dead Run thread thread-1 is archived',
  ],
  [
    'archived with another title',
    { thread: { title: 'x', archived: true } },
    `stopped Run thread thread-1 is titled x, not ${LAUNCH_KEY}`,
  ],
  ['another error', { error: 'timeout' }, 'unknown timeout'],
  [
    'linked-branch overflow is unknown before any liveness verdict',
    { error: 'thread_not_found' },
    'unknown linked branches overflow',
    { linked: 2, linkedCount: 1 },
  ],
  [
    'several linked branches stop before any liveness verdict',
    { thread: { title: LAUNCH_KEY, archived: true } },
    'stopped several linked branches: a b',
    { linked: 2, linkedCount: 2, names: ['a', 'b'] },
  ],
  [
    'several linked branches with an apostrophe stop safely',
    { thread: { title: LAUNCH_KEY, archived: true } },
    "stopped several linked branches: feat/it's feat/x",
    { linked: 2, linkedCount: 2, names: ["feat/it's", 'feat/x'] },
  ],
];

for (const [name, answer, out, options] of runThreadCases) {
  test(`run thread fence: ${name}`, async () => {
    const run = await runThreadFence(answer, options);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The agent's restart comment of attempt `n`. */
function restartBody(n: number): string {
  return `Run restarted by the conductor.\nAttempt: ${n}\nPrevious thread: none\nReason: dead\n`;
}

/** The agent's completion comment of attempt `n`. */
function completionBody(n: number): string {
  return `Run restart complete.\nAttempt: ${n}\nThread: thread-1\n`;
}

/** The gate's `restart-<f>.json`, as text, with the "Attempt" number spliced in unchanged. */
function gateItem(attempt: string | null, assigned: boolean): string {
  const number = attempt ?? 'null';
  const assignees = assigned ? '[{"login": "bot"}]' : '[]';
  return `[{"attempt": {"number": ${number}}, "content": {
    "__typename": "Issue", "number": 7, "state": "OPEN",
    "repository": {"nameWithOwner": "o/r"},
    "assignees": {"nodes": ${assignees}}}}]`;
}

interface GateCase {
  name: string;
  attempt: string | null;
  max?: number;
  assigned?: boolean;
  comments?: string[];
  body?: string;
  why?: string;
  out: string;
}

/** The gate fence, with why `W`, agent `bot`, `maxAttempts` 2 and attempt `n` unless the case says otherwise. */
async function gate(c: GateCase): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "cat > <work>/gate.jq <<'EOF'");
  const comments = (c.comments ?? []).map((body, i) => ({ at: `2026-12-06T00:00:0${i}Z`, body }));
  const prs = c.body === undefined ? [] : [{ number: 5, state: 'OPEN', isCrossRepository: false, body: c.body }];
  return runFence(
    script,
    { '<f>': G, '<agent>': 'bot', '<why>': c.why ?? 'W', '<maxAttempts>': String(c.max ?? 2) },
    {
      [`restart-${G}.json`]: gateItem(c.attempt, c.assigned ?? true),
      'restart-comments.json': JSON.stringify(comments),
      [`prs-${G}.json`]: JSON.stringify(prs),
    },
  );
}

const gateCases: GateCase[] = [
  { name: 'attempt 1.0 with no comment', attempt: '1.0', out: 'restart 2' },
  {
    name: 'attempt 1.0 with a restart comment for attempt 1',
    attempt: '1.0',
    comments: [restartBody(1)],
    out: 'stop W; the restart to attempt 1 did not finish, run: restart o/r#7 attempt 1',
  },
  {
    name: 'attempt 1.0 with an owner-ended care line for attempt 1',
    attempt: '1.0',
    body: 'Care: attempt 1; ended by the owner.',
    out: 'owner the owner took the pull request over',
  },
  {
    name: 'attempt 0 is not restartable',
    attempt: '0',
    out: 'stop W; not restartable: Attempt is not a positive whole number',
  },
  {
    name: 'a fractional attempt is not restartable',
    attempt: '1.5',
    out: 'stop W; not restartable: Attempt is not a positive whole number',
  },
  {
    name: 'a negative attempt is not restartable',
    attempt: '-1',
    out: 'stop W; not restartable: Attempt is not a positive whole number',
  },
  {
    name: 'attempts used up',
    attempt: '2',
    comments: [restartBody(2), completionBody(2)],
    out: 'stop W; attempts used up: 2 of 2',
  },
  {
    name: 'attempts left for a third',
    attempt: '2',
    max: 3,
    comments: [restartBody(2), completionBody(2)],
    out: 'restart 3',
  },
  {
    name: 'attempt 2 was already started',
    attempt: '1',
    comments: [restartBody(2)],
    out: 'stop W; attempt 2 was already started, run: restart o/r#7 attempt 2',
  },
  {
    name: 'the restart to attempt 2 did not finish',
    attempt: '2',
    comments: [restartBody(2)],
    out: 'stop W; the restart to attempt 2 did not finish, run: restart o/r#7 attempt 2',
  },
  { name: 'Attempt is empty', attempt: null, out: 'stop W; not restartable: Attempt is empty' },
  {
    name: 'the agent is not assigned',
    attempt: '1',
    assigned: false,
    out: 'stop W; not restartable: bot is not assigned',
  },
  {
    name: 'the owner ended care of attempt 1, with CRLF line ends',
    attempt: '1',
    body: 'Note\r\nCare: attempt 1; ended by the owner.\r\n',
    out: 'owner the owner took the pull request over',
  },
  {
    name: 'the owner ended care of attempt 1, not attempt 2',
    attempt: '2',
    max: 3,
    comments: [completionBody(2)],
    body: 'Care: attempt 1; ended by the owner.',
    out: 'restart 3',
  },
];

for (const c of gateCases) {
  test(`gate fence: ${c.name}`, async () => {
    const run = await gate(c);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

interface SnapshotFields {
  attempt: number;
  runThread?: string;
  state?: string;
  labels?: string[];
  assigned?: boolean;
  archived?: boolean;
  body?: string;
  phase?: string;
  blockers?: number[];
}

/** One item of `board.json` or `restart-<f>.json`, in the fields the verdict fence compares. */
function snapshotItem(o: SnapshotFields): unknown {
  const labels = o.labels ?? [];
  const blockers = o.blockers ?? [];
  const assignees = o.assigned === false ? [] : [{ login: 'bot' }];
  return [
    {
      isArchived: o.archived ?? false,
      attempt: { number: o.attempt },
      runThread: { text: o.runThread ?? '' },
      runPhase: { name: 'plan' },
      phase: { name: o.phase ?? 'Feature' },
      status: { name: 'In progress' },
      content: {
        __typename: 'Issue',
        number: 7,
        state: o.state ?? 'OPEN',
        body: o.body ?? '<!-- task: o/r/7 -->',
        repository: { nameWithOwner: 'o/r' },
        assignees: { totalCount: assignees.length, nodes: assignees },
        labels: { totalCount: labels.length, nodes: labels.map((name) => ({ name })) },
        linkedBranches: { totalCount: 0, nodes: [] },
        blockedBy: {
          totalCount: blockers.length,
          nodes: blockers.map((number) => ({ number, state: 'OPEN' })),
        },
        closedByPullRequestsReferences: { totalCount: 0, nodes: [] },
      },
    },
  ];
}

/** The verdict fence, with `board` as the snapshot that produced the verdict and `restart` the second read. */
async function verdict(board: unknown, restart: unknown): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "verdict='map");
  return runFence(
    script,
    { '<f>': G, '<repo>': 'o/r', '<issue>': '7' },
    { 'board.json': JSON.stringify(board), [`restart-${G}.json`]: JSON.stringify(restart) },
  );
}

interface VerdictCase {
  name: string;
  board: SnapshotFields;
  restart: SnapshotFields;
  out: string;
}

const verdictCases: VerdictCase[] = [
  { name: 'the same snapshot', board: { attempt: 1 }, restart: { attempt: 1 }, out: 'same' },
  {
    name: 'the owner replaced the missing thread',
    board: { attempt: 1, runThread: 'old' },
    restart: { attempt: 1, runThread: 'new' },
    out: 'unknown',
  },
  { name: 'the attempt changed', board: { attempt: 1 }, restart: { attempt: 2 }, out: 'unknown' },
  {
    name: 'the issue was closed',
    board: { attempt: 1 },
    restart: { attempt: 1, state: 'CLOSED' },
    out: 'unknown',
  },
  {
    name: 'the issue was labelled blocked',
    board: { attempt: 1 },
    restart: { attempt: 1, labels: ['Blocked'] },
    out: 'unknown',
  },
  {
    name: 'the board item was archived',
    board: { attempt: 1 },
    restart: { attempt: 1, archived: true },
    out: 'unknown',
  },
  {
    name: 'the task identity changed',
    board: { attempt: 1 },
    restart: { attempt: 1, body: '<!-- task: o/r/8 -->' },
    out: 'unknown',
  },
  {
    name: 'the phase changed',
    board: { attempt: 1 },
    restart: { attempt: 1, phase: 'Planning' },
    out: 'unknown',
  },
  {
    name: 'an open blocker appeared',
    board: { attempt: 1 },
    restart: { attempt: 1, blockers: [8] },
    out: 'unknown',
  },
];

for (const c of verdictCases) {
  test(`verdict fence: ${c.name}`, async () => {
    const run = await verdict(snapshotItem(c.board), snapshotItem(c.restart));
    try {
      assert.equal(run.code, 0, run.out);
      assert.ok(run.out.trim().startsWith(c.out), run.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

test('the stuck recheck guards the stop path too', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '## Automatic restart', '## Reports');
  assert.match(section, /stop path/);
  assert.match(section, /failed read is `unknown`/i);
  assert.match(section, /after step 6/);
});

test('a restart reuses only a live thread and keeps blocked for an archived launch', async () => {
  const doc = await readFile(DOC, 'utf8');
  const writes = writeSection(doc, '### Restart writes', '### Restart report');
  assert.match(
    writes,
    /write 5 is skipped when "Run thread" names a thread that `t3_thread_read` shows not archived under `<new key>`/i,
  );
  const write5 = writeSection(doc, '5. **Clear "Run thread".**', '6. **"Attempt"');
  assert.match(write5, /live thread/);
  assert.match(write5, /not archived/);
  const write11 = writeSection(doc, '11. **Thread.**', '12. **"Run thread"**');
  assert.match(write11, /thread\.archived` is false/);
  assert.match(write11, /keeps? `blocked`/);
  assert.match(write11, /attempt <n \+ 1>/);
});

test('Slots counts a restarted item only while the refreshed board holds it', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '### Slots', 'The candidates are taken');
  assert.match(section, /open, non-archived board issue/);
  assert.match(section, /count is by item, so an item in both counts once/);
});

/** The task-run skill, whose Apply hand-off the restart relies on. */
const TASK_RUN = path.join(path.dirname(DOC), '..', '..', 'task-run', 'SKILL.md');
/** The task-run care reference, whose routing the bare-arming reply follows. */
const CARE = path.join(path.dirname(DOC), '..', '..', 'task-run', 'references', 'care-github.md');

test('a cleared-stop recovery writes one body edit and watches before the report', async () => {
  const care = await readFile(CARE, 'utf8');
  const route = writeSection(care, "**Route 4: the mark's phase.**", "An owner's answer to an entry question");
  const guard = route.indexOf('Head review stopped');
  const handoff = route.indexOf('go on from entry step 2');
  assert.ok(guard >= 0, route);
  assert.ok(handoff > guard, route);
  const reconcile = route.indexOf('reconcile the arming line');
  assert.ok(reconcile >= 0 && reconcile < handoff, route);
  assert.match(route, /For an open, ready pull request, armed or not:/);
  assert.match(
    route,
    /Open and unarmed: after the guard and its review, resume finalize's Auto-merge rule to arm, then go on from entry step 2/,
  );
  assert.match(route, /do not return to the head review/);
  assert.match(route, /one PR-body edit/);
  assert.match(route, /bare arming line whose.*Head review:.*line names.*items 2 and 3/is);
  assert.match(route, /even when no `Head review stopped` line remains/);
  assert.ok(route.indexOf('items 2 and 3') < route.indexOf('Do not send the report'), route);
  assert.match(route, /when the ready gate already holds, review that head now, write the `Head review:` line/i);
  assert.ok(route.indexOf('review that head now') < route.indexOf('only when the gate does not hold'), route);
  assert.match(route, /An entry already past arming .*never rewritten as bare/is);
  assert.match(route, /until: "merged"`? watch.*without entry step 4's report/is);
  assert.match(route, /Do not send the report until a `Head review:` line names the reviewed head/);
  const careTurn = writeSection(care, '## A care turn', '## Fix attempts');
  assert.match(
    careTurn,
    /cleared stop's resume that pushes a new head writes the `Head review:` line right after that push and, only when the attempt's arming line is absent or bare, writes or reconciles that line to the pushed head in the same PR-body edit/is,
  );
  assert.match(careTurn, /a completed or owner-ended entry is never rewritten/);
  assert.match(careTurn, /only when the entry is absent or bare/);
  assert.match(careTurn, /call the standing `until: "merged"` watch/);
  assert.match(
    route,
    /No line:\*\* when the change is archived and the pull request is open and ready, whatever auto-merge shows, do not go back to finalize's head review operation/,
  );
  const noLine = route.slice(route.indexOf('- **No line:**'), route.indexOf('- **`arming <sha>` only:**'));
  assert.match(noLine, /whatever auto-merge shows/);
  assert.match(noLine, /Head review stopped/);
  assert.match(noLine, /before any push or Ready-gate wait/i);
  assert.ok(noLine.indexOf('Head review stopped') < noLine.indexOf('items 2 to 4'), noLine);
  assert.match(
    careTurn,
    /A replacement attempt with no line .* runs items 2 to 4 here rather than finalize's head review operation/is,
  );
});

test('the unarmed apply hand-off runs the stop guard before items 2 to 4', async () => {
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /reply processes the same stop guard before the hand-off, watch and report/i);
  assert.match(
    apply,
    /writes the `Head review:` line and, only when this attempt's arming line is absent or bare, that line to the pushed head, in one PR-body edit/is,
  );
  assert.match(apply, /a completed or owner-ended entry is never rewritten/);
  assert.match(apply, /whether or not auto-merge is armed/);
  assert.match(apply, /when it is unarmed resumes finalize's Auto-merge after the review, then hands off/);
  assert.match(
    apply,
    /there is no arming line of the current attempt, whatever auto-merge shows, do not fall through to finalize/,
  );
  assert.match(apply, /enter .*items 2 to 4 \(Monitoring\/Push\/Ready gate, Head review, then Auto-merge\)/);
  assert.match(apply, /first run care item 1's `Head review stopped` guard, as the bare-arming route does/);
  assert.ok(apply.indexOf("first run care item 1's") < apply.indexOf('items 2 to 4'), apply);
  assert.match(apply, /only then hand off, watch and report/);
  assert.match(apply, /reconciles the bare arming head before the hand-off, watch and report/);
  assert.match(
    apply,
    /bare arming line whose current head no `Head review:` line names goes on through Monitoring\/Push\/Ready gate and Head review/,
  );
  assert.match(
    apply,
    /Before resuming either an uncleared or an already cleared stop, when this attempt has no `Care:` line or only a bare `arming <sha>` line, write or reconcile/,
  );
  assert.match(apply, /an entry already past arming .*never rewritten/is);
  assert.match(apply, /or this attempt's entry is only a bare `arming <sha>` line that names another head/);
  assert.match(apply, /earlier-attempt shortcut is not taken while the line is absent or names another head/);
  assert.match(
    apply,
    /when a merge push leaves the Ready gate holding \(no failing or unfinished required check, no conflict, no unaddressed write-access comment\), review the merged head and write the `Head review:` line in the same turn/,
  );
  assert.match(apply, /until: "merged"`? watch and end without the care report/);
  assert.ok(apply.indexOf('processes the same stop guard') < apply.indexOf('then hand off'), apply);
  assert.ok(apply.indexOf('reconciles the bare arming head') < apply.indexOf('then hand off'), apply);
});

test('the apply hand-off enters care for an already armed pull request', async () => {
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /open, ready and armed/);
  assert.match(apply, /care entry at once/);
  assert.match(apply, /watch/);
  assert.match(apply, /care report/);
  assert.match(apply, /without waiting for a new arming call/);
});

test('the immediate care entry leaves a re-sent attempt to routing', async () => {
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /no arming line of the current attempt/);
  assert.match(
    apply,
    /re-sent apply instruction whose body already holds this attempt's arming line or owner-ended record follows \[care-github\.md#routing\]/i,
  );
  assert.match(apply, /owner-ended entry is preserved/);
});

test('the immediate care entry leaves an owner-ended attempt to routing', async () => {
  // An earlier attempt's arming line is present and auto-merge is armed; the current attempt's
  // record is `Care: attempt <n>; ended by the owner.`, which has no arming part.
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /no arming line of the current attempt and no owner-ended record/);
  assert.match(apply, /Care: attempt <n>; ended by the owner\./);
  assert.match(apply, /already holds this attempt's arming line or owner-ended record follows/i);
});

/** The dead check of Advance, on `<work>/dead.txt` holding one entry per line of `lines`. */
async function deadCheck(lines: string[]): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "grep -qxF '<repo>#<issue>' <work>/dead.txt");
  const text = lines.map((line) => `${line}\n`).join('');
  return runFence(script, { '<repo>': 'o/r', '<issue>': '7' }, { 'dead.txt': text });
}

const deadCases: Array<[string, string[], string]> = [
  ['the item itself', ['o/r#7'], 'dead'],
  ['another issue number and another repository', ['o/r#77', 'p/r#7'], 'answer'],
  ['an empty list', [], 'answer'],
];

for (const [name, lines, out] of deadCases) {
  test(`dead check: ${name}`, async () => {
    const run = await deadCheck(lines);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** One open board issue of the Slots fence's board, assigned to `bot` when the case says so. */
function slotItem(o: {
  number: number;
  assigned?: boolean;
  runThread?: string;
  labels?: string[];
  archived?: boolean;
}): unknown {
  const labels = o.labels ?? [];
  return {
    isArchived: o.archived ?? false,
    runThread: { text: o.runThread ?? '' },
    content: {
      __typename: 'Issue',
      number: o.number,
      state: 'OPEN',
      repository: { nameWithOwner: 'o/r' },
      assignees: { totalCount: o.assigned ? 1 : 0, nodes: o.assigned ? [{ login: 'bot' }] : [] },
      labels: { totalCount: labels.length, nodes: labels.map((name) => ({ name })) },
    },
  };
}

/** The Slots fence, on a board of `items` with `<work>/restarted.txt` and `<work>/stopped.txt` holding `keys`. */
async function slots(items: unknown[], restarted: string[], stopped: string[] = []): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), 'jq -r --arg agent <agent> --rawfile restarted');
  const lines = restarted.map((line) => `${line}\n`).join('');
  const stoppedLines = stopped.map((line) => `${line}\n`).join('');
  return runFence(
    script,
    { '<agent>': 'bot', '<in use>': '0' },
    {
      'board.json': JSON.stringify(items),
      'restarted.txt': lines,
      'stopped.txt': stoppedLines,
      'filter.txt': 'o/r#9 start\n',
    },
  );
}

interface SlotsCase {
  name: string;
  item7: { assigned?: boolean; runThread?: string; labels?: string[]; archived?: boolean };
  restarted: string[];
  stopped?: string[];
  count: string;
}

const slotsCases: SlotsCase[] = [
  {
    name: 'a restarted item that is still assigned counts once',
    item7: { assigned: true },
    restarted: ['o/r#7'],
    count: '1',
  },
  {
    name: 'a restarted blocked item without a thread is in use',
    item7: { labels: ['blocked'] },
    restarted: ['o/r#7'],
    count: '1',
  },
  {
    name: 'the same blocked item not restarted is not in use',
    item7: { labels: ['blocked'] },
    restarted: [],
    count: '0',
  },
  {
    name: 'a blocked item stays out of use even when assigned',
    item7: { assigned: true, labels: ['blocked'] },
    restarted: [],
    count: '0',
  },
  {
    name: 'a restarted item of another issue number adds nothing',
    item7: { labels: ['blocked'] },
    restarted: ['o/r#77'],
    count: '0',
  },
  {
    name: 'an archived restarted item adds nothing',
    item7: { archived: true, labels: ['blocked'] },
    restarted: ['o/r#7'],
    count: '0',
  },
  {
    name: 'an item stopped this wake is not in use even when the snapshot still has it assigned',
    item7: { assigned: true },
    restarted: [],
    stopped: ['o/r#7'],
    count: '0',
  },
  {
    name: 'a stopped item whose restart reached write 1 stays in use',
    item7: { assigned: true },
    restarted: ['o/r#7'],
    stopped: ['o/r#7'],
    count: '1',
  },
];

for (const c of slotsCases) {
  test(`slots fence: ${c.name}`, async () => {
    const items = [slotItem({ number: 7, ...c.item7 }), slotItem({ number: 9 })];
    const run = await slots(items, c.restarted, c.stopped);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.split('\n')[0], c.count);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** One line of `judged.tsv`: route, issue, message id, sender, report line and claimed branch. */
function judged(route: string, issue = 'o/r#7'): string {
  return `${route}\t${issue}\tm1\ts1\tphase-done o/r#7 attempt=1 phase=plan seq=1 head=x\t-`;
}

/** The Stuck skip fence, on `judged.tsv` holding `lines` and `unreadable.txt` holding `unreadable`. */
async function stuckSkip(lines: string[], unreadable = ''): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "grep -qxF '<repo>#<issue>' <work>/unreadable.txt");
  const judgedText = lines.map((line) => `${line}\n`).join('');
  return runFence(
    script,
    { '<repo>': 'o/r', '<issue>': '7' },
    { 'judged.tsv': judgedText, 'unreadable.txt': unreadable },
  );
}

interface SkipCase {
  name: string;
  lines: string[];
  unreadable?: string;
  out: string;
}

const skipCases: SkipCase[] = [
  { name: 'a handled line before a check line', lines: [judged('handled'), judged('check')], out: 'skip report check' },
  { name: 'a check line', lines: [judged('check')], out: 'skip report check' },
  {
    name: 'a report-only unreadable line',
    lines: [judged('report-only unreadable')],
    out: 'skip report report-only unreadable',
  },
  { name: 'an empty judged list', lines: [], out: 'judge' },
  { name: 'a handled line', lines: [judged('handled')], out: 'judge' },
  { name: 'a recorded line', lines: [judged('recorded')], out: 'judge' },
  { name: 'a superseded line', lines: [judged('superseded')], out: 'judge' },
  { name: 'an earlier-attempt line', lines: [judged('earlier-attempt')], out: 'judge' },
  { name: 'a check line of another issue', lines: [judged('check', 'o/r#77')], out: 'judge' },
  { name: 'an unreadable item', lines: [], unreadable: 'o/r#7\n', out: 'skip unreadable' },
];

for (const c of skipCases) {
  test(`stuck skip fence: ${c.name}`, async () => {
    const run = await stuckSkip(c.lines, c.unreadable);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

const S = 'o-r-7';

/** The UTC time `minutes` ago, without fractional seconds, as T3 and GitHub print it. */
function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

interface StuckCase {
  name: string;
  phase: 'plan' | 'implement' | 'care';
  minutes: number;
  key?: string;
  thread?: Record<string, unknown>;
  items?: unknown[];
  recentRuns?: unknown[];
  pending?: string[];
  out: string;
}

/** The stuck fence, on one saved T3 read and one saved pending-request answer, for 30 minutes. */
async function stuck(c: StuckCase): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "cat > <work>/stuck.jq <<'EOF'");
  const key = c.key ?? 'o/r#7 attempt 1';
  const thread = {
    threadId: 'thread-1',
    title: key,
    archived: false,
    activeRunId: null,
    status: 'idle',
    lastActivityAt: null,
    newestTurn: null,
    pendingRequestCount: 0,
    pendingBackgroundTasks: [],
    createdAt: ago(300),
    ...c.thread,
  };
  const items = c.items ?? [{ updatedAt: ago(c.minutes) }];
  const recentRuns = c.recentRuns ?? [
    { requestedAt: ago(c.minutes), startedAt: ago(c.minutes), completedAt: ago(c.minutes), status: 'completed' },
  ];
  return runFence(
    script,
    { '<f>': S, '<Run phase>': c.phase, '<reconcileMinutes>': '30', '<launch key>': key },
    {
      [`stuck-${S}.json`]: JSON.stringify({ thread, items, recentRuns }),
      [`pending-${S}.json`]: JSON.stringify({ requestIds: c.pending ?? [] }),
    },
  );
}

const stuckCases: StuckCase[] = [
  {
    name: 'a running thread',
    phase: 'implement',
    minutes: 300,
    thread: { activeRunId: 'run-1', status: 'running' },
    out: 'ok running',
  },
  {
    name: 'an idle thread with a pending request count',
    phase: 'implement',
    minutes: 300,
    thread: { pendingRequestCount: 1 },
    out: 'ok pending request',
  },
  {
    name: 'an idle thread with a pending request id',
    phase: 'implement',
    minutes: 300,
    pending: ['pr-1'],
    out: 'ok pending request',
  },
  { name: 'an item in care', phase: 'care', minutes: 300, out: 'ok Run phase care' },
  { name: 'idle for 59 minutes', phase: 'implement', minutes: 59, out: 'ok idle since' },
  {
    name: 'idle for 61 minutes in implement',
    phase: 'implement',
    minutes: 61,
    out: 'stuck Run thread thread-1 is unchanged since',
  },
  {
    name: 'idle for 61 minutes in plan',
    phase: 'plan',
    minutes: 61,
    out: 'stuck Run thread thread-1 is unchanged since',
  },
  {
    name: 'idle for 61 minutes with thread.updatedAt now',
    phase: 'implement',
    minutes: 61,
    thread: { updatedAt: ago(0) },
    out: 'stuck',
  },
  {
    name: 'an old activity item under a run completed 10 minutes ago',
    phase: 'implement',
    minutes: 61,
    items: [{ updatedAt: ago(61) }],
    recentRuns: [{ requestedAt: ago(61), startedAt: ago(61), completedAt: ago(10), status: 'completed' }],
    out: 'ok idle since',
  },
  {
    name: 'a newest run failed a minute ago',
    phase: 'plan',
    minutes: 1,
    recentRuns: [{ requestedAt: ago(1), startedAt: ago(1), completedAt: ago(1), status: 'failed' }],
    out: 'error the newest turn of Run thread thread-1 failed',
  },
  {
    name: 'a newest run failed with one pending request',
    phase: 'plan',
    minutes: 1,
    thread: { pendingRequestCount: 1 },
    recentRuns: [{ requestedAt: ago(1), startedAt: ago(1), completedAt: ago(1), status: 'failed' }],
    out: 'ok pending request',
  },
  {
    name: 'a newest run interrupted 10 minutes ago',
    phase: 'implement',
    minutes: 10,
    recentRuns: [{ requestedAt: ago(10), startedAt: ago(10), completedAt: ago(10), status: 'interrupted' }],
    out: 'ok idle since',
  },
  {
    name: 'an idle thread with one background task',
    phase: 'implement',
    minutes: 300,
    thread: { pendingBackgroundTasks: ['task-1'] },
    out: 'ok background work',
  },
  {
    name: 'an archived thread is deferred, never judged stuck',
    phase: 'implement',
    minutes: 300,
    thread: { archived: true },
    out: 'ok Run thread thread-1 is archived',
  },
  {
    name: 'a renamed thread is deferred, never judged stuck',
    phase: 'implement',
    minutes: 300,
    thread: { title: 'renamed by the owner' },
    out: 'ok Run thread thread-1 is titled renamed by the owner, not o/r#7 attempt 1',
  },
  {
    name: 'an archived thread whose newest turn failed is still deferred',
    phase: 'plan',
    minutes: 1,
    thread: { archived: true },
    recentRuns: [{ requestedAt: ago(1), startedAt: ago(1), completedAt: ago(1), status: 'failed' }],
    out: 'ok Run thread thread-1 is archived',
  },
];

for (const c of stuckCases) {
  test(`stuck fence: ${c.name}`, async () => {
    const run = await stuck(c);
    try {
      assert.equal(run.code, 0, run.out);
      assert.ok(run.out.trim().startsWith(c.out), run.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The first bash fence that contains `marker`, indented or not, for a fence whose start line holds placeholders. */
function fenceContaining(doc: string, marker: string): string {
  const fences = [...doc.matchAll(/^[ \t]*```bash\n([\s\S]*?)\n[ \t]*```/gm)]
    .map((m) => m[1])
    .filter((body) => body.includes(marker));
  if (fences.length !== 1) throw new Error(`${fences.length} bash fences contain ${marker}`);
  return fences[0];
}

const HEAD_SHA = 'a'.repeat(40);
const BASE_SHA = 'b'.repeat(40);

/** The remote-head and tree-read fence, with one gh answer per call. */
async function headTree(answers: Array<string | GhAnswer>): Promise<FenceRun> {
  const script = fenceStartingWith(
    await readFile(DOC, 'utf8'),
    'gh api repos/<repo>/git/ref/heads/<branch> --jq \\.object\\.sha 2> <work>/err\\s+# <head>',
  );
  return runFence(
    script,
    { '<repo>': 'o/r', '<branch>': BRANCH, '<default>': 'main', '<head>': HEAD_SHA, '<f>': F },
    {},
    { ghAnswers: answers },
  );
}

test('the remote-head and tree-read fence reads the head, the compare and both trees', async () => {
  const run = await headTree([
    HEAD_SHA,
    BASE_SHA,
    'openspec/changes\n',
    'openspec/changes\nopenspec/changes/add-widget\nopenspec/changes/add-widget/specs\n',
  ]);
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(await readFile(path.join(run.dir, `tree-base-${F}.txt`), 'utf8'), 'openspec/changes\n');
    assert.equal(
      await readFile(path.join(run.dir, `tree-head-${F}.txt`), 'utf8'),
      'openspec/changes\nopenspec/changes/add-widget\nopenspec/changes/add-widget/specs\n',
    );
    assert.equal(run.ghCalls.length, 4, run.ghCalls.join('\n'));
    assert.equal(run.ghCalls[0], 'api repos/o/r/git/ref/heads/feat/x --jq .object.sha');
    assert.equal(run.ghCalls[1], `api repos/o/r/compare/main...${HEAD_SHA} --jq .merge_base_commit.sha`);
    assert.ok(run.ghCalls[2].includes(`repos/o/r/git/trees/${BASE_SHA}?recursive=1`), run.ghCalls[2]);
    assert.ok(run.ghCalls[3].includes(`repos/o/r/git/trees/${HEAD_SHA}?recursive=1`), run.ghCalls[3]);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('the tree-read fence stops on an unreadable compare', async () => {
  const run = await headTree([HEAD_SHA, { code: 1, err: 'HTTP 500' }]);
  try {
    assert.equal(run.code, 0, run.out);
    assert.ok(run.out.trim().endsWith('unreadable'), run.out);
    assert.equal(run.ghCalls.length, 2, run.ghCalls.join('\n'));
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('the tree-read fence stops on an unreadable tree', async () => {
  const run = await headTree([HEAD_SHA, BASE_SHA, 'openspec/changes\n', { code: 1, err: 'HTTP 500' }]);
  try {
    assert.equal(run.code, 0, run.out);
    assert.ok(run.out.trim().endsWith('unreadable'), run.out);
    assert.equal(run.ghCalls.length, 4, run.ghCalls.join('\n'));
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('a two-wake replay never starts one attempt twice', async () => {
  const first = await gate({ name: 'replay wake 1', attempt: '1', out: 'restart 2' });
  try {
    assert.equal(first.code, 0, first.out);
    assert.equal(first.out.trim(), 'restart 2');
  } finally {
    await rm(first.dir, { recursive: true, force: true });
  }
  const second = await gate({
    name: 'replay wake 2',
    attempt: '2',
    comments: [restartBody(2)],
    out: 'stop W; the restart to attempt 2 did not finish, run: restart o/r#7 attempt 2',
  });
  try {
    assert.equal(second.code, 0, second.out);
    assert.equal(second.out.trim(), 'stop W; the restart to attempt 2 did not finish, run: restart o/r#7 attempt 2');
  } finally {
    await rm(second.dir, { recursive: true, force: true });
  }
});

test('a two-wake success derives the replacement attempt and reaches no gate', async () => {
  const first = await gate({ name: 'success wake 1', attempt: '1', out: 'restart 2' });
  let attempt = '';
  try {
    assert.equal(first.code, 0, first.out);
    const verdict = first.out.trim();
    assert.equal(verdict, 'restart 2');
    attempt = verdict.split(' ')[1] ?? '';
  } finally {
    await rm(first.dir, { recursive: true, force: true });
  }
  // Wake two derives its fixture from wake one's "restart 2": the same attempt-2 thread is read
  // by Repair's live-thread fence and by Stuck. Both return ok with no gh call, so neither the
  // gate nor a stop write is reached.
  const key = `o/r#7 attempt ${attempt}`;
  const replacement = await runThreadFence({ thread: { title: key, archived: false } }, { key });
  try {
    assert.equal(replacement.code, 0, replacement.out);
    assert.equal(replacement.out.trim(), 'ok');
    assert.equal(replacement.ghCalls.length, 0, replacement.ghCalls.join('\n'));
    assert.ok(!/^(restart|stop|dead|unknown|stopped)\b/m.test(replacement.out), replacement.out);
  } finally {
    await rm(replacement.dir, { recursive: true, force: true });
  }
  const running = await stuck({
    name: 'success wake 2 stuck',
    phase: 'implement',
    minutes: 300,
    key,
    thread: { activeRunId: 'run-2', status: 'running' },
    out: 'ok running',
  });
  try {
    assert.equal(running.code, 0, running.out);
    assert.equal(running.out.trim(), 'ok running');
    assert.equal(running.ghCalls.length, 0, running.ghCalls.join('\n'));
  } finally {
    await rm(running.dir, { recursive: true, force: true });
  }
});

test('the stop-path recheck suppresses the gate stop from the same stuck verdict', async () => {
  const attempt = '2';
  const key = `o/r#7 attempt ${attempt}`;
  const verdict = await stuck({ name: 'stop-path verdict', phase: 'implement', minutes: 61, key, out: 'stuck' });
  let why = '';
  try {
    assert.equal(verdict.code, 0, verdict.out);
    assert.ok(verdict.out.trim().startsWith('stuck '), verdict.out);
    why = verdict.out.trim().slice('stuck '.length);
  } finally {
    await rm(verdict.dir, { recursive: true, force: true });
  }
  // The same attempt-2 thread and the Stuck verdict's own why go into the gate; no hard-coded
  // reason. The gate's stop is written only after the recheck, and the recheck sees the same
  // thread archived and returns ok, so the pending stop is suppressed.
  const exhausted = await gate({
    name: 'stop-path gate',
    attempt,
    max: 2,
    comments: [restartBody(2), completionBody(2)],
    why,
    out: `stop ${why}; attempts used up: 2 of 2`,
  });
  try {
    assert.equal(exhausted.code, 0, exhausted.out);
    assert.equal(exhausted.out.trim(), `stop ${why}; attempts used up: 2 of 2`);
  } finally {
    await rm(exhausted.dir, { recursive: true, force: true });
  }
  const recheck = await stuck({
    name: 'stop-path recheck',
    phase: 'implement',
    minutes: 61,
    key,
    thread: { archived: true },
    out: 'ok Run thread thread-1 is archived',
  });
  try {
    assert.equal(recheck.code, 0, recheck.out);
    assert.equal(recheck.out.trim(), 'ok Run thread thread-1 is archived');
    assert.equal(recheck.ghCalls.length, 0, recheck.ghCalls.join('\n'));
  } finally {
    await rm(recheck.dir, { recursive: true, force: true });
  }
});

const LEGACY_RESTART_BODY = 'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: thread-1\n';

test('the old thread fence reads a legacy three-line restart comment', async () => {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), `jq -r --arg n "<n>" 'first`);
  const run = await runFence(
    script,
    { '<n>': '2', '<old thread>': 'thread-1' },
    { 'restart-comments.json': JSON.stringify([{ body: LEGACY_RESTART_BODY }]) },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'thread-1');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('restart facts flag a fractional attempt as not a positive whole number', async () => {
  const script = fenceContaining(await readFile(DOC, 'utf8'), 'branch-stop several linked branches');
  const run = await runFence(
    script,
    { '<agent>': 'bot', '<f>': F },
    { [`restart-${F}.json`]: JSON.stringify(snapshotItem({ attempt: 1.5 })) },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.ok(run.out.split('\n')[0].startsWith('attempt=invalid '), run.out);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('the filter on the restart snapshot refuses an archived or keyless item', async () => {
  const script = fenceContaining(await readFile(DOC, 'utf8'), 'cat > <work>/filter.jq');
  const repos = JSON.stringify({ 'o/r': { projectIds: ['p'], default: 'main', push: true } });
  const snapshots = [
    snapshotItem({ attempt: 1, archived: true }),
    snapshotItem({ attempt: 1, body: 'no task key here' }),
  ];
  for (const board of snapshots) {
    const run = await runFence(
      script,
      { '<agent>': 'bot' },
      { 'board.json': JSON.stringify(board), 'repos.json': repos },
    );
    try {
      assert.equal(run.code, 0, run.out);
      const line = await readFile(path.join(run.dir, 'filter.txt'), 'utf8');
      assert.equal(line.trim(), 'o/r#7 skip not-task');
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }
});

test('the worktree main-checkout check refuses the main checkout from either lookup source', async () => {
  const repo = await tempRepo();
  const worktree = await linkedWorktree(repo, { branch: BRANCH });
  try {
    const script = fenceContaining(await readFile(DOC, 'utf8'), 'main-checkout');
    const worktrees = repo.git('worktree', 'list', '--porcelain');
    const files = { [`worktrees-${F}.txt`]: worktrees };
    const refused = await runFence(script, { '<root>': repo.dir, '<worktree path>': repo.dir, '<f>': F }, files);
    assert.equal(refused.code, 0, refused.out);
    assert.equal(refused.out.trim(), 'main-checkout');
    const reused = await runFence(script, { '<root>': repo.dir, '<worktree path>': worktree.dir, '<f>': F }, files);
    assert.equal(reused.code, 0, reused.out);
    assert.equal(reused.out.trim(), 'reuse');
  } finally {
    await worktree.cleanup();
    await repo.cleanup();
  }
});

test('a resume at attempt n defers the worktree check to the launch search', async () => {
  const doc = await readFile(DOC, 'utf8');
  const writes = writeSection(doc, '### Restart writes', '### Restart report');
  assert.match(writes, /It does not run step 3/);
  assert.match(writes, /write 11 checks the worktree then/i);
  const step3 = writeSection(doc, '3. **The old thread, then its worktree.**', '4. **Remove the agent');
  assert.match(step3, /only for a fresh restart or a resume at "Attempt" `<n>` − 1/);
  const thread = writeSection(doc, '11. **Thread.**', '12. **"Run thread"**');
  assert.ok(thread.indexOf('t3_thread_search') < thread.indexOf('status --porcelain'), thread);
  assert.match(thread, /With the search finding no exact match/);
});

test('the conductor skill checks a resume worktree only when a new launch may follow', async () => {
  const skill = await readFile(path.join(path.dirname(DOC), '..', 'SKILL.md'), 'utf8');
  assert.match(skill, /at `<n>` it checks the worktree only when a new launch may follow/);
  assert.ok(!/at `<n>` it never checks the worktree/.test(skill), skill);
});

test('write 11 checks cleanliness before a new launch into an existing worktree', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '11. **Thread.**', '12. **"Run thread"**');
  assert.match(section, /git -C <worktree path> status --porcelain/);
  assert.match(section, /uncommitted changes of an earlier attempt/i);
});

test('a set thread is judged live or dead before the repository gate', async () => {
  const decide = writeSection(await readFile(DOC, 'utf8'), '### Decide', '### Record the thread');
  const liveness = decide.indexOf('before the repository gate');
  const row1 = decide.indexOf('| 1 |');
  assert.ok(liveness >= 0, decide);
  assert.ok(row1 > liveness, 'the set-thread liveness check comes before row 1');
  assert.match(decide, /dead\.txt/);
  assert.match(decide, /never searched without a `projectId`/);
});

test('the stuck recheck requires the launch key and a non-archived thread on both reads', async () => {
  const doc = await readFile(DOC, 'utf8');
  const step = writeSection(doc, '6. **The thread again, before any write.**', '7. **The restart.**');
  assert.match(step, /exact launch key/i);
  assert.match(step, /archived/);
  const last = writeSection(doc, '**The thread, last.**', '**The decision.**');
  assert.match(last, /archived/);
  assert.match(last, /launch key/i);
});

test('the owner restart refuses a fractional board attempt before the mode check', async () => {
  const mode = writeSection(await readFile(DOC, 'utf8'), '### Restart mode', '**The old thread.**');
  assert.match(mode, /attempt=invalid/);
  assert.match(mode, /positive whole number/);
});

test('the owner restart applies eligibility to the snapshot it writes', async () => {
  const preconditions = writeSection(await readFile(DOC, 'utf8'), '### Restart preconditions', 'A **fresh** restart');
  assert.match(preconditions, /Ready filter.*restart-<f>\.json/i);
  assert.match(preconditions, /archived|task key/i);
});

test('the archived-care shortcut routes the head-review stop to the care reference', async () => {
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /Head review stopped/);
  assert.match(apply, /care-github\.md#a-care-turn/);
  assert.match(apply, /ready-PR cleared-stop handling/);
  assert.match(apply, /Head review:.*right after a fast-forward push/is);
  assert.ok(apply.indexOf('draft follows finalize') < apply.indexOf('Head review stopped'), apply);
  assert.ok(apply.indexOf('first write this attempt') < apply.indexOf('then ask'), apply);
  assert.ok(apply.indexOf('Head review stopped') < apply.indexOf('open, ready and armed'), apply);
});

test('the archived care entry writes the line, watches and reports in order', async () => {
  const apply = writeSection(await readFile(TASK_RUN, 'utf8'), '**Apply.**', '**Care.**');
  const arming = apply.indexOf("this attempt's arming line");
  const handoff = apply.indexOf('then hand off');
  const watch = apply.indexOf('call the watch');
  const report = apply.indexOf('send the care report');
  assert.ok(arming >= 0 && handoff > arming && watch > handoff && report > watch, apply);
});

test('the lock wording keeps the reservation for a restarted item', async () => {
  const write1 = writeSection(await readFile(DOC, 'utf8'), '1. **Label `blocked`.**', '2. **Restart comment');
  assert.match(write1, /except its restart.*reached write 1/is);
});

test('a set thread checks branch overflow and several branches before dead', async () => {
  const decide = writeSection(await readFile(DOC, 'utf8'), '### Decide', '### Record the thread');
  const overflow = decide.indexOf('linked-branch overflow is `unknown`');
  const several = decide.indexOf('several linked branches are `stopped`');
  const dead = decide.indexOf('Only then is a `dead` verdict');
  assert.ok(overflow >= 0 && several > overflow && dead > several, decide);
});

test('a resume searches for the replacement before the resume model', async () => {
  const doc = await readFile(DOC, 'utf8');
  const find = doc.indexOf('### Find the replacement');
  const resume = doc.indexOf('### Resume phase');
  const preconditions = doc.indexOf('### Restart preconditions');
  assert.ok(find >= 0 && find < resume && resume < preconditions, `${find} ${resume} ${preconditions}`);
  const section = writeSection(doc, '### Find the replacement', '### Resume phase');
  assert.match(section, /before the \[Resume phase\]/);
  assert.match(section, /before any launch-only precondition/);
  assert.match(section, /no \[Resume phase\].*read and no model check/is);
  assert.match(section, /write 12/);
  const pre = writeSection(doc, '### Restart preconditions', '### Restart writes');
  assert.match(pre, /Find the replacement.*finds none/is);
  const thread = writeSection(doc, '11. **Thread.**', '12. **"Run thread"**');
  assert.match(thread, /Find the replacement.*answer/is);
});

test('writes 5 and 10 skip launch-only reads for a search-found replacement', async () => {
  const doc = await readFile(DOC, 'utf8');
  const write5 = writeSection(doc, '5. **Clear "Run thread".**', '6. **"Attempt"');
  assert.match(write5, /Find the replacement/);
  assert.match(write5, /found one/);
  const write10 = writeSection(doc, '10. **Branch.**', '11. **Thread.**');
  const skip = write10.slice(0, write10.indexOf('Otherwise'));
  assert.match(skip, /Find the replacement/);
  assert.match(skip, /found one/);
  assert.match(skip, /skip this write/);
  const writes = writeSection(doc, 'Which writes run:', 'A resume decides by the board');
  assert.match(writes, /Find the replacement/);
  assert.doesNotMatch(writes, /write 11 search/);
});

test('the conductor skill looks for a live replacement before the launch-only checks', async () => {
  const skill = await readFile(path.join(path.dirname(DOC), '..', 'SKILL.md'), 'utf8');
  const preflight = writeSection(
    skill,
    '1. **Preflight** as "Check the triggers" does, resolving',
    '2. **Preconditions,**',
  );
  assert.match(preflight, /resolving no model/);
  const pre = writeSection(skill, '2. **Preconditions,**', '3. **The lock.**');
  const launchOnly = pre.indexOf('**Launch-only checks,** only when a launch may follow');
  assert.ok(launchOnly >= 0, pre);
  assert.match(pre.slice(launchOnly), /A live one is reused without them/);
  for (const check of ['the model of the resume phase', 'a remote head', 'change folder', 'an open pull request']) {
    assert.ok(pre.indexOf(check) > launchOnly, `${check} is a launch-only check`);
  }
});

test('write 7 is read back without the resume phase reads', async () => {
  const write7 = writeSection(await readFile(DOC, 'utf8'), '7. **"Run phase".**', '8. **Status');
  assert.match(write7, /Read back: `run-phase=`/);
  assert.doesNotMatch(write7, /#resume-phase/);
});
