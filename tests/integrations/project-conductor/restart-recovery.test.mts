import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, runFence } from '../../support/doc-fence.mts';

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

test('the apply instruction names the change folder', async () => {
  const fence = fenceStartingWith(await readFile(DOC, 'utf8'), '<c>openspec-apply-change', 'text');
  assert.ok(fence.split('\n').includes('Change folder: <change folder>'), fence);
});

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

/** The "Run thread" fence, on one saved `t3_thread_read` answer of the thread `thread-1`. */
async function runThreadFence(answer: unknown): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "jq -r --arg id '<run thread>'");
  return runFence(
    script,
    { '<run thread>': 'thread-1', '<launch key>': LAUNCH_KEY, '<f>': G },
    { [`run-thread-${G}.json`]: JSON.stringify(answer) },
  );
}

const runThreadCases: Array<[string, unknown, string]> = [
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
];

for (const [name, answer, out] of runThreadCases) {
  test(`run thread fence: ${name}`, async () => {
    const run = await runThreadFence(answer);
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
  out: string;
}

/** The gate fence, with why `W`, agent `bot`, `maxAttempts` 2 and attempt `n` unless the case says otherwise. */
async function gate(c: GateCase): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "cat > <work>/gate.jq <<'EOF'");
  const comments = (c.comments ?? []).map((body, i) => ({ at: `2026-12-06T00:00:0${i}Z`, body }));
  const prs = c.body === undefined ? [] : [{ number: 5, state: 'OPEN', isCrossRepository: false, body: c.body }];
  return runFence(
    script,
    { '<f>': G, '<agent>': 'bot', '<why>': 'W', '<maxAttempts>': String(c.max ?? 2) },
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
function slotItem(o: { number: number; assigned?: boolean; runThread?: string; labels?: string[] }): unknown {
  const labels = o.labels ?? [];
  return {
    isArchived: false,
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

/** The Slots fence, on a board of `items` with `<work>/restarted.txt` holding `restarted`. */
async function slots(items: unknown[], restarted: string[]): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), 'jq -r --arg agent <agent> --rawfile restarted');
  const lines = restarted.map((line) => `${line}\n`).join('');
  return runFence(
    script,
    { '<agent>': 'bot', '<in use>': '0' },
    { 'board.json': JSON.stringify(items), 'restarted.txt': lines, 'filter.txt': 'o/r#9 start\n' },
  );
}

interface SlotsCase {
  name: string;
  item7: { assigned?: boolean; runThread?: string; labels?: string[] };
  restarted: string[];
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
];

for (const c of slotsCases) {
  test(`slots fence: ${c.name}`, async () => {
    const items = [slotItem({ number: 7, ...c.item7 }), slotItem({ number: 9 })];
    const run = await slots(items, c.restarted);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.split('\n')[0], c.count);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}
