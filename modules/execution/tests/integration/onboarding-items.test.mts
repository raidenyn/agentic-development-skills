// The item lists of project-conductor's onboarding: each documented command that reads the board's items, run on
// hand-made items, and judged by the conductor's own rules where it repeats one.
import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';
import type { FenceOptions } from '../../../../tests/support/doc-fence.mts';

const REFERENCE = fileURLToPath(
  new URL('../../skills/project-conductor/references/onboarding-github.md', import.meta.url),
);
const FILL = { '<agent>': 'bot', '<env id>': 'env-1', '<project id>': 'PVT_1' };
const PLAN = '<!-- plan: a/b -->';

/** Runs one documented fence on the given files; what it printed, line by line, and the files it wrote. */
async function fence(
  name: string,
  files: Record<string, string>,
  options: FenceOptions & { fill?: Record<string, string>; read?: string[] } = {},
) {
  const script = fenceStartingWith(await readFile(REFERENCE, 'utf8'), `# onboard:${name}\\n`);
  const { fill, read, ...rest } = options;
  const run = await runFence(script, { ...FILL, ...fill }, files, rest);
  const written: Record<string, string> = {};
  for (const file of read ?? []) written[file] = await readFile(path.join(run.dir, file), 'utf8');
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0, run.out);
  return { lines: run.out.split('\n').filter((line) => line !== ''), written, ghCalls: run.ghCalls };
}

/** One line of `items.jsonl`: a trusted, open, unblocked and untaken Ready issue, with the given changes. */
function item(number: number, change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    repo: 'o/r',
    owner: 'o',
    number,
    itemId: `I${number}`,
    title: `t${number}`,
    body: 'text',
    phase: null,
    status: 'Ready',
    attempt: null,
    runPhase: null,
    runThread: null,
    assignees: [],
    labels: [],
    branches: [],
    closing: [],
    blockers: [],
    author: 'o',
    edits: [],
    ...change,
  };
}

const lines = (items: Array<Record<string, unknown>>): string => items.map((i) => `${JSON.stringify(i)}\n`).join('');
/** The items as `# onboard:trusted` leaves them, all trusted unless the item says otherwise. */
const trusted = (items: Array<Record<string, unknown>>): Record<string, string> => ({
  'items-trusted.jsonl': lines(items.map((i) => ({ trusted: true, ...i }))),
});
const settings = (skill: Record<string, string | null>): Record<string, string> => ({
  'settings.json': JSON.stringify({ skill: { planning: null, outline: null, close: null, ...skill } }),
});

const list = (nodes: unknown[], totalCount = nodes.length) => ({ totalCount, nodes });
/** One item of the board read as GitHub answers it. */
function node(number: number, content: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) {
  return {
    id: `I${number}`,
    isArchived: false,
    status: { name: 'Ready' },
    phase: null,
    runPhase: null,
    attempt: null,
    runThread: null,
    content: {
      __typename: 'Issue',
      number,
      title: `t${number}`,
      state: 'OPEN',
      body: 'text',
      repository: { nameWithOwner: 'o/r', owner: { login: 'o' } },
      author: { login: 'o' },
      assignees: list([]),
      labels: list([]),
      blockedBy: list([]),
      linkedBranches: list([]),
      closedByPullRequestsReferences: list([]),
      userContentEdits: list([]),
      ...content,
    },
    ...fields,
  };
}
const page = (nodes: unknown[]): string =>
  JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } });

test('the board read gives one line per open issue, and null for a list that was cut', async () => {
  const facts = node(
    1,
    {
      assignees: list([{ login: 'bot' }]),
      blockedBy: list([{ number: 9, state: 'OPEN' }]),
      linkedBranches: list([{ ref: null }]),
      closedByPullRequestsReferences: list([{ isCrossRepository: true, authorAssociation: 'NONE' }]),
      userContentEdits: list([{ editor: null, deletedAt: null }]),
      author: null,
    },
    { phase: { name: 'Close' }, attempt: { number: 2 }, runPhase: { name: 'plan' }, runThread: { text: 'T' } },
  );
  const cut = node(2, { blockedBy: list([], 51), userContentEdits: list([], 101), labels: list([], 21) });
  const pages =
    page([facts, null, node(3, { state: 'CLOSED' }), node(4, {}, { isArchived: true })]) +
    page([cut, { id: 'P', isArchived: false, content: { __typename: 'PullRequest' } }]);
  const { written } = await fence('items', {}, { ghAnswers: [pages], read: ['items.jsonl'] });
  const read = written['items.jsonl']!.trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(read, [
    item(1, {
      phase: 'Close',
      attempt: 2,
      runPhase: 'plan',
      runThread: 'T',
      assignees: ['bot'],
      branches: [null],
      closing: [{ cross: true, association: 'NONE' }],
      blockers: [{ number: 9, state: 'OPEN' }],
      author: null,
      edits: [{ editor: null, deleted: false }],
    }),
    item(2, { blockers: null, edits: null, labels: null }),
  ]);
});

test('an item is trusted by the conductor rule', async () => {
  const items = [
    item(1),
    item(2, { author: 'bot', edits: [{ editor: 'o', deleted: false }] }),
    item(3, { author: 'stranger' }),
    item(4, { edits: [{ editor: 'stranger', deleted: false }] }),
    item(5, { edits: [{ editor: 'o', deleted: true }] }),
    item(6, { edits: [{ editor: null, deleted: false }] }),
    item(7, { author: null }),
    item(8, { edits: null }),
  ];
  const { written } = await fence('trusted', { 'items.jsonl': lines(items) }, { read: ['items-trusted.jsonl'] });
  const read = written['items-trusted.jsonl']!.trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    read.filter((i) => i.trusted).map((i) => i.number),
    [1, 2],
  );
  assert.equal(read.length, items.length);
});

test('the plan items without Phase Close are listed', async () => {
  const items = [
    item(1, { body: `${PLAN}\r\n\r\ntext` }),
    item(2, { body: PLAN, phase: 'Outline' }),
    item(3, { body: PLAN, phase: 'Close' }),
    item(4, { body: `text\n${PLAN}` }),
    item(5, { body: '<!-- task: a/b/1 -->', phase: 'Planning' }),
  ];
  const { lines: out } = await fence('plan-items', trusted(items));
  assert.deepEqual(out, ['o/r#1\tI1\tnone', 'o/r#2\tI2\tOutline']);
});

const option = (id: string, name: string, color = 'BLUE') => ({ id, name, color, description: `d-${name}` });
const field = (options: unknown[], change: Record<string, unknown> = {}): Record<string, string> => ({
  'fields.json': [
    { id: 'F0', name: 'Title', dataType: 'TITLE' },
    { id: 'F1', name: 'Phase', dataType: 'SINGLE_SELECT', options, ...change },
  ]
    .map((f) => JSON.stringify(f))
    .join('\n'),
});

test('the option Close is added once, and every other option keeps its id, color and description', async () => {
  const old = [option('a', 'Build'), option('b', 'Outline', 'RED')];
  const { lines: out, written } = await fence('phase-options', field(old), { read: ['phase.json'] });
  assert.deepEqual(out, ['add']);
  assert.deepEqual(JSON.parse(written['phase.json']!), {
    field: 'F1',
    options: [...old, { name: 'Close', color: 'GRAY', description: '' }],
  });
  assert.deepEqual((await fence('phase-options', field([...old, option('c', 'Close')]))).lines, ['present']);
});

test('a Phase field onboarding cannot use is an owner step, and nothing is planned beside it', async () => {
  const cases: Array<[Record<string, string>, RegExp]> = [
    [{ 'fields.json': JSON.stringify({ id: 'F0', name: 'Title', dataType: 'TITLE' }) }, /no field `Phase`/],
    [field([], { name: 'phase' }), /`phase`/],
    [field([], { dataType: 'TEXT', options: undefined }), /`Phase` is a TEXT field/],
    [field([option('a', 'close')]), /option `close`/],
  ];
  for (const [files, said] of cases) {
    const { lines: out } = await fence('phase-options', files);
    assert.equal(out.length, 1, out.join('\n'));
    assert.match(out[0]!, /^owner step: /);
    assert.match(out[0]!, said);
  }
});

test('an item whose first line, Phase or state changed since the survey is not written', async () => {
  const survey = trusted([item(1, { body: `${PLAN}\r\ntext` })]);
  const now = (body: string, phase: string | null, state = 'OPEN', isArchived = false) =>
    JSON.stringify({ data: { node: { isArchived, phase: phase && { name: phase }, content: { state, body } } } });
  const verdict = async (answer: string) =>
    (await fence('plan-item-now', survey, { ghAnswers: [answer], fill: { '<item id>': 'I1' } })).lines;
  assert.deepEqual(await verdict(now(`${PLAN}\nother text`, null)), ['unchanged']);
  assert.deepEqual(await verdict(now(PLAN, 'Close')), ['changed']);
  assert.deepEqual(await verdict(now('text', null)), ['changed']);
  assert.deepEqual(await verdict(now(PLAN, null, 'CLOSED')), ['changed']);
  assert.deepEqual(await verdict(now(PLAN, null, 'OPEN', true)), ['changed']);
});

test('a skill is proposed only when every trusted item of its kind names the same one', async () => {
  const run = (skill: string) => `<!-- task: a/b/1 -->\r\n<!-- run: ${skill} -->\r\ntext`;
  const items = [
    item(1, { phase: 'Outline', body: run('x:one') }),
    item(2, { phase: 'Outline', body: run('x:one') }),
    item(3, { phase: 'Outline', body: run('evil'), trusted: false }),
    item(4, { phase: 'Planning', body: run('p') }),
    item(5, { phase: 'Planning', body: 'no line' }),
    item(6, { phase: 'Build', body: run('b') }),
  ];
  const none = await fence('skills', { ...trusted(items), ...settings({}) });
  assert.deepEqual(none.lines, [
    'skill.Planning\task\to/r#4,o/r#5',
    'skill.Outline\tx:one\to/r#1,o/r#2,o/r#3',
    'skill.Close\task\tnone',
  ]);
  const differ = [
    item(1, { body: `${PLAN}\n<!-- run: a -->` }),
    item(2, { phase: 'Close', body: 'x\n<!-- run: b -->' }),
  ];
  const some = await fence('skills', { ...trusted(differ), ...settings({ planning: 'p', outline: 'o' }) });
  assert.deepEqual(some.lines, ['skill.Close\task\to/r#1,o/r#2']);
});

test('the items that will start are the Ready ones nothing else stops, with what holds an item run', async () => {
  const items = [
    item(1),
    item(2, { assignees: ['bot'], phase: 'Build' }),
    item(3, { phase: 'Outline' }),
    item(4, { phase: 'Planning' }),
    item(5, { body: PLAN }),
    item(6, { body: PLAN }),
    item(7, { blockers: [{ number: 9, state: 'CLOSED' }] }),
    item(8, { closing: [{ cross: true, association: 'NONE' }] }),
    item(20, { status: 'Backlog' }),
    item(21, { trusted: false }),
    item(22, { blockers: [{ number: 9, state: 'OPEN' }] }),
    item(23, { assignees: ['o'] }),
    item(24, { assignees: ['bot', 'o'] }),
    item(25, { attempt: 1 }),
    item(26, { runPhase: 'plan' }),
    item(27, { runThread: 'T' }),
    item(28, { branches: [null] }),
    item(29, { closing: [{ cross: false, association: 'NONE' }] }),
    item(30, { closing: [{ cross: true, association: 'MEMBER' }] }),
    ...['assignees', 'labels', 'branches', 'closing', 'blockers'].map((name, i) => item(31 + i, { [name]: null })),
  ];
  const files = { ...trusted(items), ...settings({ outline: 'o' }) };
  const plan = {
    'planned-skill.json': JSON.stringify({ planning: null, outline: 'o', close: 'c' }),
    'planned-close.json': JSON.stringify(['I5']),
  };
  assert.deepEqual((await fence('will-start', { ...files, ...plan })).lines, [
    'o/r#1\tnone\tstarts',
    'o/r#2\tBuild\tstarts',
    'o/r#3\tOutline\tstarts',
    'o/r#4\tPlanning\theld: no-skill',
    'o/r#5\tnone\treleased',
    'o/r#6\tnone\theld: phase-not-close',
    'o/r#7\tnone\tstarts',
    'o/r#8\tnone\tstarts',
  ]);
  const asIs = (await fence('will-start', files)).lines;
  assert.ok(asIs.includes('o/r#5\tnone\theld: phase-not-close'), asIs.join('\n'));
});

test('the claims an earlier version broke off are listed', async () => {
  const claimed = { status: 'In progress', assignees: ['bot'] };
  const items = [
    item(1, claimed),
    item(2, { ...claimed, status: 'In Review' }),
    item(3, { ...claimed, attempt: 1 }),
    item(4, { ...claimed, runPhase: 'plan' }),
    item(5, { ...claimed, runThread: 'T' }),
    item(6, { ...claimed, assignees: ['o'] }),
    item(7, { assignees: ['bot'] }),
  ];
  const { lines: out } = await fence('old-claims', trusted(items));
  assert.deepEqual(out, ['o/r#1\tIn progress', 'o/r#2\tIn Review']);
});

/** The documented settings parser, as the boards command finds it in the run's folder. */
async function parserFile(): Promise<string> {
  const doc = await readFile(REFERENCE, 'utf8');
  const script = fenceStartingWith(doc, 'cat > <work>/settings\\.jq');
  return /<<'EOF'\n([\s\S]*?\n)EOF\n/.exec(script)![1]!;
}

test('the boards of this server are found, and an owner that cannot be read is named', async () => {
  const readme = (conductor: string) =>
    ['<!-- project-conductor -->', '```text', `conductor: ${conductor}`, 'skill.Close: c', '```'].join('\n');
  const board = (number: number, text: string, closed = false) => ({
    id: `PVT_${number}`,
    number,
    url: `https://github.com/users/o/projects/${number}`,
    closed,
    readme: text,
  });
  const projects = [
    board(1, readme('server:env-1')),
    board(2, readme('server:env-1')),
    board(3, readme('server:other')),
    board(4, readme('held')),
    board(5, 'no block'),
    board(6, readme('server:env-1'), true),
  ];
  const {
    lines: out,
    written,
    ghCalls,
  } = await fence(
    'boards',
    { 'discovery-owners.txt': 'broken\no\nmany\n', 'settings.jq': await parserFile() },
    {
      ghAnswers: [
        { code: 1, err: 'no access\nmore' },
        JSON.stringify({ projects, totalCount: 6 }),
        JSON.stringify({ projects: [], totalCount: 1001 }),
      ],
      read: ['boards/PVT_2/settings.json'],
      prepare: async (dir) => void (await mkdir(path.join(dir, 'boards'), { recursive: true })),
    },
  );
  assert.deepEqual(out, [
    'unreadable\tbroken\tno access',
    'board\tPVT_2\thttps://github.com/users/o/projects/2',
    'unreadable\tmany\tonly 0 of 1001 boards were read',
  ]);
  assert.equal(JSON.parse(written['boards/PVT_2/settings.json']!).skill.close, 'c');
  // `totalCount` counts closed boards, which gh leaves out of the list without `--closed`.
  for (const call of ghCalls) assert.match(call, /^project list --owner \S+ --closed /);
});
