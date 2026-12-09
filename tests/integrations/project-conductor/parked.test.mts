import assert from 'node:assert/strict';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, type GhAnswer, runFence } from '../../support/doc-fence.mts';

const AGENT = 'agent';
const READ = ': > <work>/parked-unreadable.txt';
const LAST = 'scan_ok=1';
const DECIDE = "if \\[ '<start ran>' != yes \\]";
const FILTER = 'cat > <work>/filter.jq';

interface Comment {
  id: number;
  body: string;
  user: { login: string };
  html_url: string;
}

function comment(id: number, body: string, login = AGENT): Comment {
  return { id, body, user: { login }, html_url: `https://github.com/c/${id}` };
}

/** A parked question as `task-run` writes it: the marker line is empty, the reason line follows. */
function parked(id: number, reason: string): Comment {
  return comment(
    id,
    `Question from the task thread.\nResume in phase: implement.\n\nParked: ${reason}.\nWhich device?\n`,
  );
}

/** One board item in the shape of `board.json`; `labels` defaults to `blocked`. */
function item(repo: string, issue: number, over: { labels?: string[]; more?: number; phase?: string | null } = {}) {
  const labels = over.labels ?? ['Blocked'];
  const phase = over.phase === undefined ? 'implement' : over.phase;
  return {
    isArchived: false,
    runPhase: phase === null ? null : { name: phase },
    content: {
      __typename: 'Issue',
      number: issue,
      state: 'OPEN',
      repository: { nameWithOwner: repo },
      labels: { totalCount: labels.length + (over.more ?? 0), nodes: labels.map((name) => ({ name })) },
    },
  };
}

interface Wake {
  items: unknown[];
  /** The answers of `gh`: the comments of each blocked item, in board order. */
  comments: Array<Comment[] | GhAnswer>;
  /** `filter.txt`, left out of the folder when `null`. */
  filter?: string | null;
  startRan?: string;
  /** `parked-last.txt`: the set reported last. */
  last?: string;
}

interface WakeResult {
  list: string;
  /** `parked-unreadable.txt`, one issue per line. */
  unreadable: string;
  decision: string;
  calls: string[];
}

/** Run the Read fence, then the Decide fence on what it wrote. */
async function wake(input: Wake): Promise<WakeResult> {
  const doc = await readFile(DOC, 'utf8');
  const dirs: string[] = [];
  const keep = (run: FenceRun): FenceRun => {
    dirs.push(run.dir);
    return run;
  };
  try {
    const read = keep(
      await runFence(
        fenceStartingWith(doc, READ),
        { '<agent>': AGENT },
        { 'board.json': JSON.stringify(input.items) },
        { ghAnswers: input.comments.map((c) => (Array.isArray(c) ? JSON.stringify(c) : c)) },
      ),
    );
    assert.equal(read.code, 0);
    const file = (name: string) => readFile(path.join(read.dir, name), 'utf8');
    const unreadable = await file('parked-unreadable.txt');
    const decide = keep(
      await runFence(
        fenceStartingWith(doc, DECIDE),
        { '<start ran>': input.startRan ?? 'yes' },
        {
          'parked.json': await file('parked.json'),
          'parked-unreadable.txt': unreadable,
          'parked-read': '',
          'parked-last.txt': `${input.last ?? 'none'}\n`,
          ...(input.filter === null
            ? {}
            : { 'filter.txt': input.filter ?? 'a/x#1 skip not-ready\nb/y#1 skip not-ready\n' }),
        },
      ),
    );
    assert.equal(decide.code, 0);
    return { list: read.out, unreadable, decision: decide.out.trim(), calls: read.ghCalls };
  } finally {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
}

const TWO = [item('b/y', 1), item('a/x', 1, { phase: 'care' })];
const Q1 = parked(101, 'no watch is reachable');
const Q2 = parked(102, 'no homepc skill on this host');
/** One parked item as the Read fence writes it to `parked.json`. */
const LIST = [
  {
    repo: 'b/y',
    issue: 1,
    phase: 'implement',
    question: 101,
    url: 'https://github.com/c/101',
    reason: 'no watch is reachable',
  },
];

/** Replace `rm` on the fence's PATH with one that fails for `name`, as an unreadable directory would. */
async function failingRm(dir: string, name: string): Promise<void> {
  const file = path.join(dir, 'bin', 'rm');
  await writeFile(file, `#!/bin/sh\nfor arg in "$@"; do case "$arg" in *${name}) exit 1;; esac; done\nexit 0\n`);
  await chmod(file, 0o755);
}

test('two parked items and no Ready item: the decision is send, and both are listed', async () => {
  const run = await wake({ items: TWO, comments: [[Q1], [Q2]] });
  assert.equal(
    run.list,
    '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n' +
      '- [a/x#1](https://github.com/c/102): no homepc skill on this host. Resumes in phase: care.\n',
  );
  assert.equal(run.decision, 'send 101 102');
  assert.deepEqual(run.calls, [
    'api repos/b/y/issues/1/comments --paginate',
    'api repos/a/x/issues/1/comments --paginate',
  ]);
});

test('a parked line without its final full stop is listed as with it', async () => {
  const open = { ...Q1, body: Q1.body.replace('reachable.', 'reachable') };
  const run = await wake({ items: [TWO[0]], comments: [[open]] });
  assert.equal(
    run.list,
    '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n',
  );
  assert.equal(run.decision, 'send 101');
});

const DECISIONS: Array<Wake & { name: string; decision: string }> = [
  { name: 'same set', items: TWO, comments: [[Q1], [Q2]], last: '101 102', decision: 'reported' },
  {
    name: 'a third parked item',
    items: [...TWO, item('a/x', 9)],
    comments: [[Q1], [Q2], [parked(104, 'needs a test account')]],
    last: '101 102',
    decision: 'send 101 102 104',
  },
  {
    name: 'one answered, its label gone',
    items: [TWO[0], item('a/x', 1, { labels: [] })],
    comments: [[Q1]],
    last: '101 102',
    decision: 'send 101',
  },
  {
    name: 'the same issue parked again with a new question',
    items: [TWO[0]],
    comments: [[Q1, comment(104, 'Answer from the task thread.\n> try now\n'), parked(105, 'offline')]],
    last: '101',
    decision: 'send 105',
  },
  {
    name: 'the set reported last is unreadable',
    items: TWO,
    comments: [[Q1], [Q2]],
    last: 'unknown',
    decision: 'hold: the set reported last is unreadable',
  },
  {
    name: 'the line reported last was cut and not read on',
    items: TWO,
    comments: [[Q1], [Q2]],
    last: 'cut item-2',
    decision: 'hold: the set reported last is unreadable',
  },
  {
    name: 'a Ready item without a free slot',
    items: TWO,
    comments: [[Q1], [Q2]],
    filter: 'a/x#7 start\n',
    decision: 'hold: an item is Ready',
  },
  ...['no-project:a/x', 'gap:projects:a/x', 'overflow:labels', 'taken:assignee', 'untrusted'].map((reason) => ({
    name: `a Ready item skipped as ${reason}`,
    items: TWO,
    comments: [[Q1], [Q2]],
    filter: `a/x#7 skip ${reason}\n`,
    decision: 'hold: an item is Ready',
  })),
  {
    name: 'a label list longer than its page that holds blocked',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { out: JSON.stringify([{ name: 'x' }, { name: 'Blocked' }]) }, [Q2]],
    decision: 'send 101 102',
  },
  {
    name: 'a label list longer than its page without blocked',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { out: JSON.stringify([{ name: 'x' }]) }],
    decision: 'send 101',
  },
  {
    name: 'a longer label list that shows blocked but cannot be read whole',
    items: [item('b/y', 1, { more: 20 })],
    comments: [{ code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'a longer label list with a broken answer',
    items: [item('b/y', 1, { more: 20 })],
    comments: [{ out: '[{"name": ' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'a label list that cannot be read whole',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'Start did not run',
    items: TWO,
    comments: [[Q1], [Q2]],
    startRan: 'no',
    decision: 'hold: Start did not run',
  },
  {
    name: 'unreadable comments',
    items: TWO,
    comments: [[Q1], { code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  { name: 'nothing blocked', items: [item('a/x', 1, { labels: [] })], comments: [], decision: 'none' },
];

for (const { name, decision, ...input } of DECISIONS) {
  test(`parked decision: ${name}`, async () => {
    assert.equal((await wake(input)).decision, decision);
  });
}

const NOT_PARKED: Array<{ name: string; comments: Comment[] }> = [
  {
    name: 'a plain question',
    comments: [comment(1, 'Question from the task thread.\nResume in phase: plan.\n\nWhich?\n')],
  },
  {
    name: 'a plain question that quotes a Parked line',
    comments: [
      comment(1, 'Question from the task thread.\nResume in phase: plan.\n\nIs this line right?\nParked: no device.\n'),
    ],
  },
  { name: 'an answered question', comments: [Q1, comment(102, 'Answer from the task thread.\n> go\n')] },
  { name: 'a later conductor stop', comments: [Q1, comment(102, 'Run stopped by the conductor.\nStep: Repair.\n')] },
  { name: 'a later restart', comments: [Q1, comment(102, 'Run restarted by the conductor.\nAttempt: 2\n')] },
  { name: 'a question by another account', comments: [{ ...Q1, user: { login: 'someone' } }] },
  { name: 'no comment', comments: [] },
  { name: 'a parked line with only a full stop', comments: [parked(1, '')] },
  {
    name: 'a parked line with no reason',
    comments: [comment(1, 'Question from the task thread.\nResume in phase: plan.\n\nParked: \nWhich device?\n')],
  },
];

for (const { name, comments } of NOT_PARKED) {
  test(`not parked: ${name}`, async () => {
    const run = await wake({ items: [TWO[0]], comments: [comments] });
    assert.equal(run.list, '');
    assert.equal(run.decision, 'none');
  });
}

test('CRLF comments and an empty Run phase are read', async () => {
  const crlf = { ...Q1, body: Q1.body.replaceAll('\n', '\r\n') };
  const run = await wake({ items: [item('b/y', 1, { phase: null })], comments: [[crlf]] });
  assert.equal(run.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: plan.\n');
});

test('a page that fails after the first lists no item', async () => {
  const run = await wake({ items: [TWO[0]], comments: [{ out: JSON.stringify([Q1]), code: 1 }] });
  assert.equal(run.list, '');
  assert.equal(run.decision, 'hold: an item is unreadable');
});

const BOARD = '## Wake: board https://github.com/users/o/projects/6';

async function lastReported(items: Array<{ text: string; type?: string; textTruncated?: boolean }>): Promise<string> {
  const scan = items.map((message, index) => ({
    type: 'assistant_message',
    textTruncated: false,
    itemId: `item-${index + 1}`,
    position: index + 1,
    ...message,
  }));
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), LAST),
    {},
    { 'parked-scan-1.json': JSON.stringify(scan.slice(1)), 'parked-scan-2.json': JSON.stringify(scan.slice(0, 1)) },
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0);
  return run.out;
}

test('the set reported last comes from the newest wake report that holds the line', async () => {
  const out = await lastReported([
    { text: `${BOARD}\nParked reported: 101.\n\nTrigger: timer` },
    { text: `${BOARD}\r\nParked reported: 101 102.\r\n\r\nTrigger: timer` },
    { text: `${BOARD}\n\nTrigger: timer` },
    { text: 'Parked reported: 7.', type: 'user_message' },
    { text: 'The line will be\nParked reported: 8.' },
  ]);
  assert.equal(out, '101 102\n');
});

test('none is a set reported last, and no line prints nothing', async () => {
  assert.equal(await lastReported([{ text: `${BOARD}\nParked reported: none.\n` }]), 'none\n');
  assert.equal(await lastReported([{ text: `${BOARD}\n\nTrigger: timer` }]), '');
});

test('a report with a sentence before its heading counts', async () => {
  const text = `All steps are complete. Here is the wake report.\n\n${BOARD}\n\nParked reported: 101.\n\nTrigger: timer`;
  assert.equal(await lastReported([{ text }]), '101\n');
});

test('a line cut off by the read is named, never skipped for an older one', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const cut = { text: `${BOARD}\n\nParked reported: 101 10`, textTruncated: true };
  assert.equal(await lastReported([old, cut]), 'cut item-2\n');
  assert.equal(await lastReported([old, { text: `${cut.text}2.\n\nTrigger: timer` }]), '101 102\n');
});

for (const [name, text] of [
  ['inside the marker', `A sentence first.\n\n${BOARD}\n\nParked rep`],
  ['right after the heading', `${BOARD}\n`],
  ['inside the heading', 'A long text first.\n\n## Wake: bo'],
  ['before the heading', 'A long text first.'],
]) {
  test(`a read cut ${name} is read on, never skipped for an older report`, async () => {
    const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
    assert.equal(await lastReported([old, { text, textTruncated: true }]), 'cut item-2\n');
  });
}

test('a truncated report whose first line is another one is passed over', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const without = { text: `${BOARD}\n\nTrigger: timer\n\n### Repa`, textTruncated: true };
  assert.equal(await lastReported([old, without]), '101\n');
});

test('a matching line lower in the report does not override the header line', async () => {
  const quoted = [
    `${BOARD}\n\nParked reported: 101 102.\n\nTrigger: timer\n\n## Example\n\nParked reported: 7.\n`,
    `${BOARD}\n\nParked reported: 101 102.\n\nTrigger: timer\n\`\`\`text\nParked reported: 7.\n\`\`\`\n`,
    `${BOARD}\n\nParked reported: 101 102.\n\nTrigger: timer\n\n### Parked reported: 7.\n`,
  ];
  for (const text of quoted) assert.equal(await lastReported([{ text }]), '101 102\n');
});

test('a complete report whose first line under the heading is not the marker is passed over', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const other = { text: `${BOARD}\n\nTrigger: timer\n\nParked reported: 7.\n` };
  assert.equal(await lastReported([old, other]), '101\n');
});

test('a zero-byte comments answer leaves the item unreadable, never a partial list', async () => {
  const empty = await wake({ items: TWO, comments: [[Q1], { out: '' }] });
  assert.equal(
    empty.list,
    '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n',
  );
  assert.equal(empty.decision, 'hold: an item is unreadable');
  const nil = await wake({ items: TWO, comments: [[Q1], { out: 'null' }] });
  assert.equal(nil.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n');
  assert.equal(nil.decision, 'hold: an item is unreadable');
});

test('a zero-byte labels answer is unreadable, never an empty label list', async () => {
  const overflow = [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })];
  for (const answer of [{ out: '' }, { out: 'null' }]) {
    const run = await wake({ items: overflow, comments: [[Q1], answer] });
    assert.equal(
      run.list,
      '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n',
    );
    assert.equal(run.decision, 'hold: an item is unreadable');
    assert.deepEqual(run.calls, [
      'api repos/b/y/issues/1/comments --paginate',
      'api repos/a/x/issues/1/labels --paginate',
    ]);
  }
});

test('an unreadable Ready filter holds the message', async () => {
  const run = await wake({ items: TWO, comments: [[Q1], [Q2]], filter: null });
  assert.equal(run.decision, 'hold: the Ready filter could not be read');
});

test('a failed Ready filter run leaves no filter.txt, so the decision holds', async () => {
  const read = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), FILTER),
    { '<agent>': AGENT },
    { 'board.json': '{', 'repos.json': '{}', 'filter.txt': 'a/x#1 start\n' },
  );
  const filter = await readFile(path.join(read.dir, 'filter.txt'), 'utf8').catch(() => null);
  await rm(read.dir, { recursive: true, force: true });
  assert.notEqual(read.code, 0);
  assert.equal(filter, null);

  const decideFiles: Record<string, string> = {
    'parked.json': '[]',
    'parked-unreadable.txt': '',
    'parked-read': '',
    'parked-last.txt': 'none\n',
  };
  if (filter !== null) decideFiles['filter.txt'] = filter;
  const decide = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), DECIDE),
    { '<start ran>': 'yes' },
    decideFiles,
  );
  await rm(decide.dir, { recursive: true, force: true });
  assert.equal(decide.code, 0);
  assert.equal(decide.out.trim(), 'hold: the Ready filter could not be read');
});

test('a directory at filter.txt cannot absorb the published result', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), FILTER),
    { '<agent>': AGENT },
    { 'board.json': '[]', 'repos.json': '{}', 'filter.txt/x': '' },
  );
  const filter = await readFile(path.join(run.dir, 'filter.txt'), 'utf8').catch(() => null);
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0);
  assert.equal(filter, '');
});

test('a failed filter.txt removal fails the fence', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), FILTER),
    { '<agent>': AGENT },
    { 'board.json': '[]', 'repos.json': '{}', 'filter.txt/x': '' },
    { errexit: false, prepare: (dir) => failingRm(dir, 'filter.txt') },
  );
  const filter = await readFile(path.join(run.dir, 'filter.txt'), 'utf8').catch(() => null);
  await rm(run.dir, { recursive: true, force: true });
  assert.notEqual(run.code, 0);
  assert.equal(filter, null);
});

test('a fenced example of a report is not the last reported set', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n\`\`\`text\n${BOARD}\n\nParked reported: 7.\n\nTrigger: timer\n\`\`\`\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a report cut inside a fence that started before its heading is read on', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n\`\`\`text\n${BOARD}\n\nParked reported: 7.`;
  assert.equal(await lastReported([old, { text: example, textTruncated: true }]), 'cut item-2\n');
});

test('a tilde-fenced example of a report is not the last reported set', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n~~~text\n${BOARD}\n\nParked reported: 7.\n~~~\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a marker inside a closed fence cannot claim the next fence', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `~~~text\n- Example:\n  ~~~\n\n  ~~~text\n${BOARD}\nParked reported: 7.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text }]), '101\n');
});

test('a three-backtick line does not close a four-backtick fence', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n\`\`\`\`text\n\`\`\`\n${BOARD}\n\nParked reported: 7.\n\`\`\`\`\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a read cut inside an introductory fence is read on, never skipped for an older report', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const cut = 'Here is the shape of a report:\n\n```text\n';
  assert.equal(await lastReported([old, { text: cut, textTruncated: true }]), 'cut item-2\n');
  const readOn = `Here is the shape of a report:\n\n\`\`\`text\nParked reported: 7.\n\`\`\`\n\n${BOARD}\n\nParked reported: 102.\n`;
  assert.equal(await lastReported([old, { text: readOn }]), '102\n');
});

test('a fence opened in an introductory list item ends with the item, so the report below counts', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\n\n  ~~~text\n  sample\n\n${BOARD}\nParked reported: 102.\n`;
  assert.equal(await lastReported([old, { text }]), '102\n');
});

test('an indented fence outside a list item hides the report it holds', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n  ~~~text\n${BOARD}\nParked reported: 7.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a bare fence that ends a list-item fence is read as an opener, not a closer', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const quoted = `- Example:\n\n  ~~~text\n  sample\n~~~\n${BOARD}\nParked reported: 7.\n~~~\n`;
  assert.equal(await lastReported([old, { text: quoted }]), '101\n');
  assert.equal(await lastReported([old, { text: `${quoted}\n${BOARD}\nParked reported: 102.\n` }]), '102\n');
});

test('a four-space fence line does not close a top-level fence opened at two spaces', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `Here is the shape of the report:\n\n  ~~~text\n  sample\n    ~~~\n${BOARD}\nParked reported: 7.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a two-space fence in an ordered list item is top level, and hides the report it holds', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const example = `10. Example:\n\n  ~~~text\n  sample\n${BOARD}\nParked reported: 7.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text: example }]), '101\n');
});

test('a lazy continuation line keeps a two-space fence inside its list item', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\ncontinued\n\n  ~~~text\n  sample\n\n${BOARD}\nParked reported: 102.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text }]), '102\n');
});

test('an unindented heading right after a list-item fence ends it', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\n\n  ~~~text\n  sample\n${BOARD}\nParked reported: 102.\n`;
  assert.equal(await lastReported([old, { text }]), '102\n');
});

test('a paragraph after a blank line ends the list, so the fence is top level', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\n\nOutside paragraph.\n\n  ~~~text\n  sample\n${BOARD}\nParked reported: 7.\n  ~~~\n`;
  assert.equal(await lastReported([old, { text }]), '101\n');
});

test('an indented paragraph inside the list keeps a three-space fence in the item', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\n\n  inside paragraph.\n\n   ~~~text\n  sample\n${BOARD}\nParked reported: 102.\n   ~~~\n`;
  assert.equal(await lastReported([old, { text }]), '102\n');
});

test('a quote inside the list does not put the fence outside the item', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const text = `- Example:\n\n  > Inside paragraph.\n\n   ~~~text\n  sample\n${BOARD}\nParked reported: 102.\n   ~~~\n`;
  assert.equal(await lastReported([old, { text }]), '102\n');
});

test('a single complete line under the heading passes over only when the text ends with a newline', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const complete = { text: `${BOARD}\n\nTrigger: timer\n`, textTruncated: true };
  assert.equal(await lastReported([old, complete]), '101\n');
  const noNewline = { text: `${BOARD}\n\nTrigger: timer`, textTruncated: true };
  assert.equal(await lastReported([old, noNewline]), 'cut item-2\n');
});

test('a scan file the parser cannot read makes the set reported last unknown', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), LAST),
    {},
    {
      'parked-scan-1.json': '{"items": [',
    },
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0);
  assert.equal(run.out, 'unknown\n');
});

test('a history page that is not an items array makes the set reported last unknown', async () => {
  const scan = [
    {
      type: 'assistant_message',
      text: `${BOARD}\n\nParked reported: 101.\n`,
      textTruncated: false,
      itemId: 'item-1',
      position: 1,
    },
  ];
  for (const page of ['null', '{}']) {
    const run = await runFence(
      fenceStartingWith(await readFile(DOC, 'utf8'), LAST),
      {},
      { 'parked-scan-1.json': JSON.stringify(scan), 'parked-scan-2.json': page },
    );
    await rm(run.dir, { recursive: true, force: true });
    assert.equal(run.code, 0);
    assert.equal(run.out, 'unknown\n');
  }
});

test('an empty history page makes the set reported last unknown', async () => {
  const scan = [
    {
      type: 'assistant_message',
      text: `${BOARD}\n\nParked reported: 101.\n`,
      textTruncated: false,
      itemId: 'item-1',
      position: 1,
    },
  ];
  for (const page of ['', ' \n\t\n']) {
    const run = await runFence(
      fenceStartingWith(await readFile(DOC, 'utf8'), LAST),
      {},
      { 'parked-scan-1.json': JSON.stringify(scan), 'parked-scan-2.json': page },
    );
    await rm(run.dir, { recursive: true, force: true });
    assert.equal(run.code, 0);
    assert.equal(run.out, 'unknown\n');
  }
});

test('a comments answer with an entry that is not a comment leaves its item unreadable', async () => {
  const run = await wake({ items: TWO, comments: [[Q1], { out: '[{}]' }] });
  assert.equal(run.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n');
  assert.equal(run.unreadable, 'a/x#1\n');
  assert.equal(run.decision, 'hold: an item is unreadable');
});

test('a comment with an id and a user but no body leaves its item unreadable', async () => {
  const incomplete = { ...comment(102, 'x') } as Partial<Comment>;
  delete incomplete.body;
  const run = await wake({ items: TWO, comments: [[Q1], { out: JSON.stringify([incomplete]) }] });
  assert.equal(run.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n');
  assert.equal(run.unreadable, 'a/x#1\n');
  assert.equal(run.decision, 'hold: an item is unreadable');
  const empty = await wake({ items: TWO, comments: [[Q1], { out: JSON.stringify([comment(102, '')]) }] });
  assert.equal(empty.unreadable, '');
  assert.equal(empty.decision, 'send 101');
});

test('a board that cannot be read as an array fails the read and writes no parked list', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), READ),
    { '<agent>': AGENT },
    { 'board.json': '{}' },
  );
  const listed = await readFile(path.join(run.dir, 'parked.txt'), 'utf8').catch(() => null);
  const json = await readFile(path.join(run.dir, 'parked.json'), 'utf8').catch(() => null);
  await rm(run.dir, { recursive: true, force: true });
  assert.notEqual(run.code, 0);
  assert.equal(listed, null);
  assert.equal(json, null);
});

test('a failed Read removes even a parked list and marker left by an earlier run', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), READ),
    { '<agent>': AGENT },
    {
      'board.json': '{}',
      'parked.json': JSON.stringify(LIST),
      'parked.txt': '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n',
      'parked-read': '',
    },
  );
  const [listed, json, marker] = await Promise.all(
    ['parked.txt', 'parked.json', 'parked-read'].map((name) =>
      readFile(path.join(run.dir, name), 'utf8').catch(() => null),
    ),
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.notEqual(run.code, 0);
  assert.equal(listed, null);
  assert.equal(json, null);
  assert.equal(marker, null);
});

test('a failed parked path removal fails the read', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), READ),
    { '<agent>': AGENT },
    { 'board.json': '[]', 'parked.json/x': '' },
    { errexit: false, prepare: (dir) => failingRm(dir, 'parked.json') },
  );
  const [json, listed, marker] = await Promise.all(
    ['parked.json', 'parked.txt', 'parked-read'].map((name) =>
      readFile(path.join(run.dir, name), 'utf8').catch(() => null),
    ),
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.notEqual(run.code, 0);
  assert.equal(json, null);
  assert.equal(listed, null);
  assert.equal(marker, null);
});

test('a directory at the parked items path fails the read', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), READ),
    { '<agent>': AGENT },
    {
      'board.json': JSON.stringify([item('b/y', 1, { labels: [] })]),
      'parked-items.jsonl/x': '',
    },
    { errexit: false },
  );
  const [json, listed, marker] = await Promise.all(
    ['parked.json', 'parked.txt', 'parked-read'].map((name) =>
      readFile(path.join(run.dir, name), 'utf8').catch(() => null),
    ),
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.notEqual(run.code, 0);
  assert.equal(json, null);
  assert.equal(listed, null);
  assert.equal(marker, null);
});

test('a parked read that did not complete holds the message', async () => {
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), DECIDE),
    { '<start ran>': 'yes' },
    {
      'parked.json': JSON.stringify(LIST),
      'parked-unreadable.txt': '',
      'parked-last.txt': 'none\n',
      'filter.txt': 'a/x#1 skip not-ready\n',
    },
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0);
  assert.equal(run.out.trim(), 'hold: the parked list is unreadable');
});

test('a parked list that is not an array holds the message', async () => {
  for (const parked of ['{"question": 101}', 'not json']) {
    const run = await runFence(
      fenceStartingWith(await readFile(DOC, 'utf8'), DECIDE),
      { '<start ran>': 'yes' },
      {
        'parked.json': parked,
        'parked-unreadable.txt': '',
        'parked-read': '',
        'parked-last.txt': '101\n',
        'filter.txt': 'a/x#1 skip not-ready\n',
      },
    );
    await rm(run.dir, { recursive: true, force: true });
    assert.equal(run.code, 0);
    assert.equal(run.out.trim(), 'hold: the parked list is unreadable');
  }
});
