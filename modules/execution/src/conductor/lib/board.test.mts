import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { boardState, fakeGitHub, fakeItem, issueKey } from '../../../../../tests/support/conductor/fake-github.mts';
import {
  addLabel,
  agentLogin,
  compareChanges,
  createLabel,
  FRAGMENTS,
  launchKeyThreads,
  parseBoardUrl,
  postComment,
  readBoard,
  readBoardItems,
  readComments,
  readHooks,
  readLabelEvents,
  readReadmeById,
  readRepo,
  remoteHead,
  removeLabel,
  rereadIssue,
  writeHook,
} from './board.mts';
import type { Caller, Deps, Hook } from './conductor.types.mts';
import { CommandError } from './github.mts';

/** The deps of a board read: only `gh` is reached, so every other caller is the same fake. */
const depsOf = (gh: Caller): Deps => ({
  gh,
  git: gh,
  t3: gh,
  readFile: async () => '',
  now: () => new Date('2026-12-13T05:00:00Z'),
  nonce: () => 'nonce-1',
  open: async () => {
    throw new Error('no secret file');
  },
  uid: 0,
  t3Home: '/t3',
  templatesDir: '',
});

const fixture = (name: string): string =>
  readFileSync(new URL(`../../../tests/support/fixtures/conductor/${name}`, import.meta.url), 'utf8');
const PROJECT = 'PVT_kwHOD4ARxs4BvpTS';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const notFound = { code: 1, stderr: 'gh: Not Found (HTTP 404)' };

function reread(mutate: (issue: any) => void = () => {}): string {
  const body = JSON.parse(fixture('reread.json'));
  mutate(body.data.repository.issue);
  return JSON.stringify(body);
}

test('FRAGMENTS carry the updatedAt of a single-select value and the issue id', () => {
  assert.match(FRAGMENTS, /ProjectV2ItemFieldSingleSelectValue \{ name updatedAt \}/);
  assert.match(FRAGMENTS, /fragment IssueFacts on Issue \{\s+id number title/);
});

test('rereadIssue decodes the fixture into one board item', async () => {
  let seen: string[] = [];
  const gh = fakeCaller([
    [
      /^api graphql /,
      (args) => {
        seen = args;
        return { stdout: fixture('reread.json') };
      },
    ],
  ]);
  const { items, editIds } = await rereadIssue(gh, REPO, 1, PROJECT);
  assert.equal(items.length, 1);
  const item = items[0]!;
  assert.equal(item.id, 'PVTI_lAHOD4ARxs4BvpTSzhQ-7AU');
  assert.equal(item.type, 'ISSUE');
  assert.equal(item.isArchived, false);
  assert.deepEqual(item.status, { name: 'Backlog', updatedAt: '2026-12-13T04:19:46Z' });
  assert.equal(item.phase?.name, 'Feature');
  assert.equal(item.runPhase, null);
  assert.equal(item.content.id, 'I_kwDOWRYHIs8AAAABn8cvNw');
  assert.equal(item.content.number, 1);
  assert.equal(item.content.repository.nameWithOwner, REPO);
  assert.equal(item.content.assignees.totalCount, 0);
  assert.deepEqual(item.content.editIds, []);
  assert.deepEqual(editIds, []);
  assert.equal('projectItems' in item.content, false);
  assert.deepEqual(seen.slice(0, 2), ['api', 'graphql']);
  assert.ok(seen.includes('owner=raidenyn-shadow'));
  assert.ok(seen.includes('name=conductor-workflow-scratch'));
  assert.ok(seen.includes('n=1'));
});

test('rereadIssue returns the edit ids newest first and keeps the edits shape', async () => {
  const body = reread((issue) => {
    issue.userContentEdits = {
      totalCount: 2,
      nodes: [
        { id: 'UCE_2', editor: { login: 'a' }, deletedAt: null },
        { id: 'UCE_1', editor: null, deletedAt: '2026-12-13T05:00:00Z' },
      ],
    };
  });
  const gh = fakeCaller([[/^api graphql /, { stdout: body }]]);
  const { items, editIds } = await rereadIssue(gh, REPO, 1, PROJECT);
  assert.deepEqual(editIds, ['UCE_2', 'UCE_1']);
  assert.deepEqual(items[0]!.content.editIds, ['UCE_2', 'UCE_1']);
  assert.deepEqual(items[0]!.content.userContentEdits, {
    totalCount: 2,
    nodes: [
      { editor: { login: 'a' }, deletedAt: null },
      { editor: null, deletedAt: '2026-12-13T05:00:00Z' },
    ],
  });
});

test('rereadIssue drops an item of another board', async () => {
  const gh = fakeCaller([[/^api graphql /, { stdout: fixture('reread.json') }]]);
  assert.deepEqual((await rereadIssue(gh, REPO, 1, 'PVT_other')).items, []);
});

test('rereadIssue throws when the project items overflow', async () => {
  const gh = fakeCaller([[/^api graphql /, { stdout: reread((issue) => (issue.projectItems.totalCount = 21)) }]]);
  await assert.rejects(rereadIssue(gh, REPO, 1, PROJECT), {
    name: 'Error',
    message: 'gh api graphql: the issue sits on 21 boards, 1 were read',
  });
});

test('rereadIssue throws on GraphQL errors with exit 0 and on a missing issue', async () => {
  const withErrors = fakeCaller([[/^api graphql /, { stdout: '{"errors":[{"message":"boom"}],"data":null}' }]]);
  await assert.rejects(rereadIssue(withErrors, REPO, 1, PROJECT), CommandError);
  const missing = fakeCaller([[/^api graphql /, { stdout: '{"data":{"repository":{"issue":null}}}' }]]);
  await assert.rejects(rereadIssue(missing, REPO, 1, PROJECT), /gh api graphql: the issue was not found/);
  const failed = fakeCaller([[/^api graphql /, { code: 1, stderr: 'boom' }]]);
  await assert.rejects(rereadIssue(failed, REPO, 1, PROJECT), /gh api graphql: exit 1: boom/);
});

test('parseBoardUrl reads a user board and an organization board', () => {
  assert.deepEqual(parseBoardUrl('https://github.com/users/u/projects/6'), { root: 'user', login: 'u', number: 6 });
  assert.deepEqual(parseBoardUrl('https://github.com/orgs/o/projects/2/views/1'), {
    root: 'organization',
    login: 'o',
    number: 2,
  });
});

test('parseBoardUrl throws on anything else', () => {
  for (const url of [
    '',
    'https://github.com/o/r',
    'https://github.com/users/u/projects/x',
    'http://github.com/users/u/projects/6',
    'https://example.com/users/u/projects/6',
    'https://github.com/users/u/projects/6/extra',
  ]) {
    assert.throws(() => parseBoardUrl(url), /not a GitHub Project board URL/, url);
  }
});

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/6';
const READY_README = '{"data":{"owner":{"projectV2":{"readme":"hello\\n<!-- project-conductor -->"}}}}';

const ID_QUERY = /projectV2\(number: \$number\) \{ id \}/;
const FIELDS_QUERY = /\{ fields\(first: 100\)/;
const ID_ANSWER = JSON.stringify({ data: { owner: { projectV2: { id: PROJECT } } } });

/** The fields fixture, as the fields query answers it. */
const fieldsAnswer = (text: string): string =>
  JSON.stringify({ data: { owner: { projectV2: { fields: { nodes: JSON.parse(text).fields } } } } });

function boardCaller(fields: string | { code: number | null; stderr: string; timedOut?: boolean }) {
  const fieldList = typeof fields === 'string' ? { stdout: fieldsAnswer(fields) } : fields;
  return fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [FIELDS_QUERY, fieldList],
    [/^api graphql /, { stdout: READY_README }],
  ]);
}

test('readBoard maps the field fixture to FieldIds', async () => {
  const gh = boardCaller(fixture('fields.json'));
  assert.deepEqual(await readBoard(gh, BOARD), {
    projectId: PROJECT,
    readme: 'hello\n<!-- project-conductor -->',
    fields: {
      status: 'PVTSSF_lAHOD4ARxs4BvpTSzhtov10',
      ready: '0b1d4ace',
      inProgress: '5c6b6863',
      runPhase: 'PVTSSF_lAHOD4ARxs4BvpTSzhtoxGM',
      plan: 'dc2e3575',
      implement: '923c896e',
      care: '217b7950',
      attempt: 'PVTF_lAHOD4ARxs4BvpTSzhtoxGQ',
      runThread: 'PVTF_lAHOD4ARxs4BvpTSzhtoxGU',
    },
  });
  const query = gh.calls.find((c) => c.startsWith('api graphql'))!;
  assert.match(query, /owner: user\(login: \$login\)/);
  assert.match(query, /-f login=raidenyn-shadow -F number=6$/);
});

test('readBoard reads an organization board with the organization root', async () => {
  const gh = fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [FIELDS_QUERY, { stdout: fieldsAnswer(fixture('fields.json')) }],
    [/^api graphql /, { stdout: READY_README }],
  ]);
  await readBoard(gh, 'https://github.com/orgs/o/projects/2');
  assert.equal(gh.calls.length, 3);
  for (const call of gh.calls) assert.match(call, /owner: organization\(login: \$login\)/);
  // The fake answers whatever is selected, so the selection the gaps depend on is asserted here.
  assert.match(gh.calls[2]!, /\.\.\. on ProjectV2SingleSelectField \{ id name options \{ id name \} \}/);
});

test('readBoard gives a gap when option care is missing', async () => {
  const fields = JSON.parse(fixture('fields.json'));
  const runPhase = fields.fields.find((f: any) => f.name === 'Run phase');
  runPhase.options = runPhase.options.filter((o: any) => o.name !== 'care');
  const result = await readBoard(boardCaller(JSON.stringify(fields)), BOARD);
  assert.deepEqual(result.fields, {
    gap: "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor. (missing option Run phase / care)",
  });
});

test('readBoard words every gap of the preflight table', async () => {
  const empty = JSON.stringify({ fields: [] });
  const { fields } = await readBoard(boardCaller(empty), BOARD);
  assert.deepEqual(fields, {
    gap: [
      "Add the option `Ready` to the board's Status field, spelled exactly so. (missing option Status / Ready)",
      "Add the option `In progress` to the board's Status field, spelled exactly so. (missing option Status / In progress)",
      "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor. (missing option Run phase / plan)",
      "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor. (missing option Run phase / implement)",
      "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor. (missing option Run phase / care)",
      'Add the field to the board, or run the onboarding procedure of project-conductor. (missing field Attempt)',
      'Add the field to the board, or run the onboarding procedure of project-conductor. (missing field Run thread)',
    ].join('\n'),
  });
});

test('readBoard reads a board without a Phase field as one with no gap', async () => {
  const fields = JSON.parse(fixture('fields.json'));
  fields.fields = fields.fields.filter((f: any) => f.name !== 'Phase');
  const { fields: result } = await readBoard(boardCaller(JSON.stringify(fields)), BOARD);
  assert.equal('gap' in result, false);
});

test('readBoard matches option names exactly, case included', async () => {
  const fields = JSON.parse(fixture('fields.json'));
  fields.fields.find((f: any) => f.name === 'Status').options[1].name = 'ready';
  const { fields: result } = await readBoard(boardCaller(JSON.stringify(fields)), BOARD);
  assert.deepEqual(result, {
    gap: "Add the option `Ready` to the board's Status field, spelled exactly so. (missing option Status / Ready)",
  });
});

const NO_ACCESS_ANSWERS = [
  'gh: Your token has not been granted the required scopes to execute this query.',
  'error: your authentication token is missing required scopes [read:project]\nTo request it, run:  gh auth refresh -s read:project',
  'GraphQL: Could not resolve to a ProjectV2 with the number 6. (user.projectV2)',
  "GraphQL: Could not resolve to a User with the login of 'raidenyn-shadow'. (user)",
  "GraphQL: Could not resolve to an Organization with the login of 'o'. (organization)",
  'GraphQL: Your token has not been granted the required scopes to execute this query. (INSUFFICIENT_SCOPES)',
  'GraphQL: Resource not accessible by personal access token (user.projectV2)',
];

test('readBoard turns an access answer of the field list into the whole-board gap', async () => {
  for (const stderr of NO_ACCESS_ANSWERS) {
    const result = await readBoard(boardCaller({ code: 1, stderr }), BOARD);
    assert.deepEqual(
      result.fields,
      {
        gap: 'Give the agent account access to the board, with the `project` token scope. (gh api graphql (board fields): exit 1)',
      },
      stderr,
    );
  }
});

test('readBoard throws on a timed-out or otherwise failed field list', async () => {
  const timedOut = { code: null, stderr: '', timedOut: true };
  await assert.rejects(
    readBoard(boardCaller(timedOut), BOARD),
    /gh api graphql \(board fields\): exit null \(time limit\)/,
  );
  const other = { code: 1, stderr: 'GraphQL: API rate limit exceeded for user ID 1.' };
  await assert.rejects(
    readBoard(boardCaller(other), BOARD),
    /gh api graphql \(board fields\): exit 1: GraphQL: API rate limit/,
  );
  const network = { code: 1, stderr: 'error connecting to api.github.com' };
  await assert.rejects(readBoard(boardCaller(network), BOARD), CommandError);
  const scopeTimedOut = { code: null, stderr: 'missing required scopes', timedOut: true };
  await assert.rejects(readBoard(boardCaller(scopeTimedOut), BOARD), CommandError);
});

test('readBoard throws on a failed id read, GraphQL errors and a missing board', async () => {
  const noId = fakeCaller([[ID_QUERY, { code: 1, stderr: 'no access' }]]);
  await assert.rejects(readBoard(noId, BOARD), /gh api graphql \(board id\): exit 1: no access/);
  const errors = fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [/^api graphql /, { stdout: '{"errors":[{"message":"x"}]}' }],
  ]);
  await assert.rejects(readBoard(errors, BOARD), CommandError);
  const none = fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [/^api graphql /, { stdout: '{"data":{"owner":{"projectV2":null}}}' }],
  ]);
  await assert.rejects(readBoard(none, BOARD), /gh api graphql: the board was not found/);
});

test('readBoard takes a null readme as empty', async () => {
  const gh = fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [FIELDS_QUERY, { stdout: fieldsAnswer(fixture('fields.json')) }],
    [/^api graphql /, { stdout: '{"data":{"owner":{"projectV2":{"readme":null}}}}' }],
  ]);
  assert.equal((await readBoard(gh, BOARD)).readme, '');
});

test('readRepo returns the repository as GitHub spells it', async () => {
  const gh = fakeCaller([
    [
      /^api repos\/O\/R$/,
      { stdout: '{"full_name":"o/r","default_branch":"main","permissions":{"push":false},"owner":{"login":"o"}}' },
    ],
  ]);
  assert.deepEqual(await readRepo(gh, 'O/R'), { nameWithOwner: 'o/r', defaultBranch: 'main', push: false, owner: 'o' });
});

test('readRepo takes missing permissions and an empty repository as no push and no default branch', async () => {
  const gh = fakeCaller([
    [/^api repos\//, { stdout: '{"full_name":"o/r","default_branch":null,"owner":{"login":"o"}}' }],
  ]);
  assert.deepEqual(await readRepo(gh, 'o/r'), { nameWithOwner: 'o/r', defaultBranch: null, push: false, owner: 'o' });
});

test('readRepo answers unreadable on 404 and throws on another failure', async () => {
  assert.deepEqual(await readRepo(fakeCaller([[/^api repos\//, notFound]]), 'o/r'), { unreadable: true });
  await assert.rejects(readRepo(fakeCaller([[/^api repos\//, { code: 1, stderr: 'HTTP 500' }]]), 'o/r'), /exit 1/);
});

test('agentLogin trims the login and rejects an empty answer', async () => {
  assert.equal(
    await agentLogin(fakeCaller([[/^api user --jq \.login$/, { stdout: 'raidenyn-shadow\n' }]])),
    'raidenyn-shadow',
  );
  await assert.rejects(agentLogin(fakeCaller([[/^api user/, { stdout: '\n' }]])), /gh api user: exit 0: no login/);
  await assert.rejects(agentLogin(fakeCaller([[/^api user/, { code: 4, stderr: 'not logged in' }]])), /exit 4/);
});

test('remoteHead returns the sha, null on 404, and throws on another failure', async () => {
  const sha = 'd39efb6241b21eb4467ba6539b0c3eb31ed29f5c';
  const ok = fakeCaller([[/^api repos\/o\/r\/git\/ref\/heads\/task\/1-x$/, { stdout: `{"object":{"sha":"${sha}"}}` }]]);
  assert.equal(await remoteHead(ok, 'o/r', 'task/1-x'), sha);
  assert.equal(await remoteHead(fakeCaller([[/^api repos\//, notFound]]), 'o/r', 'b'), null);
  await assert.rejects(
    remoteHead(fakeCaller([[/^api repos\//, { code: 1, stderr: 'HTTP 502' }]]), 'o/r', 'b'),
    /exit 1/,
  );
  await assert.rejects(remoteHead(fakeCaller([[/^api repos\//, { stdout: '{}' }]]), 'o/r', 'b'), /no sha/);
});

test('compareChanges counts one added change folder in the fixture', async () => {
  const gh = fakeCaller([
    [/^api repos\/o\/r\/compare\/main\.\.\.fixture-compare/, { stdout: fixture('compare.json') }],
  ]);
  assert.deepEqual(await compareChanges(gh, 'o/r', 'main', 'fixture-compare'), {
    aheadBy: 1,
    addedChangeFolders: ['add-greet'],
    filesComplete: true,
  });
});

test('compareChanges ignores archive, other statuses and other paths, and lists a folder once', async () => {
  const files = [
    { filename: 'openspec/changes/archive/2026-01-01-x/proposal.md', status: 'added' },
    { filename: 'openspec/changes/old/proposal.md', status: 'modified' },
    { filename: 'openspec/changes/new/proposal.md', status: 'added' },
    { filename: 'openspec/changes/new/tasks.md', status: 'added' },
    { filename: 'openspec/changes/loose.md', status: 'added' },
    { filename: 'src/openspec/changes/z/a.md', status: 'added' },
  ];
  const gh = fakeCaller([[/^api repos\//, { stdout: JSON.stringify({ ahead_by: 3, files }) }]]);
  assert.deepEqual(await compareChanges(gh, 'o/r', 'main', 'b'), {
    aheadBy: 3,
    addedChangeFolders: ['new'],
    filesComplete: true,
  });
  const archived = fakeCaller([[/^api repos\//, { stdout: JSON.stringify({ ahead_by: 1, files: [files[0]] }) }]]);
  assert.deepEqual(await compareChanges(archived, 'o/r', 'main', 'b'), {
    aheadBy: 1,
    addedChangeFolders: [],
    filesComplete: true,
  });
});

test('compareChanges marks a file list at the 300-file cap as maybe cut', async () => {
  const files = Array.from({ length: 300 }, (_, i) => ({ filename: `src/f${i}.ts`, status: 'added' }));
  const gh = fakeCaller([[/^api repos\//, { stdout: JSON.stringify({ ahead_by: 2, files }) }]]);
  assert.equal((await compareChanges(gh, 'o/r', 'main', 'b')).filesComplete, false);
  const fewer = fakeCaller([[/^api repos\//, { stdout: JSON.stringify({ ahead_by: 2, files: files.slice(1) }) }]]);
  assert.equal((await compareChanges(fewer, 'o/r', 'main', 'b')).filesComplete, true);
});

test('a repository with more than one slash is refused before any call', async () => {
  const gh = fakeCaller([]);
  await assert.rejects(rereadIssue(gh, 'a/b/c', 1, PROJECT), /not a repository: a\/b\/c/);
  assert.deepEqual(gh.calls, []);
});

test('compareChanges throws on a failure and on an answer without ahead_by', async () => {
  await assert.rejects(compareChanges(fakeCaller([[/^api repos\//, notFound]]), 'o/r', 'a', 'b'), /exit 1/);
  await assert.rejects(compareChanges(fakeCaller([[/^api repos\//, { stdout: '{}' }]]), 'o/r', 'a', 'b'), /ahead_by/);
});

test('launchKeyThreads delegates to the exact-title thread filter', async () => {
  const t3 = fakeCaller([
    [
      /^thread list --project \/p --json$/,
      {
        stdout: JSON.stringify([
          { threadId: 't1', title: 'o/r#1 attempt 1' },
          { threadId: 't2', title: 'o/r#11 attempt 1' },
        ]),
      },
    ],
  ]);
  assert.deepEqual(await launchKeyThreads(t3, '/p', 'o/r#1 attempt 1'), ['t1']);
});

test('readReadmeById throws when the node is not found, and takes a null readme as empty', async () => {
  const none = fakeCaller([[/^api graphql /, { stdout: '{"data":{"node":null}}' }]]);
  await assert.rejects(readReadmeById(none, PROJECT), /gh api graphql: the board was not found/);
  const empty = fakeCaller([[/^api graphql /, { stdout: '{"data":{"node":{"readme":null}}}' }]]);
  assert.equal(await readReadmeById(empty, PROJECT), '');
});

// ---- the board-wide reads and writes ----

const PRIMARY = 'https://github.com/users/raidenyn-shadow/projects/1';
const NOW = '2026-12-13T05:00:00Z';

test('readBoardItems reads a board of 120 items over two pages and names each once', async () => {
  const state = boardState({ readme: 'the readme' });
  for (let n = 2; n <= 120; n += 1) state.boards[0]!.items.push(fakeItem(n));
  const gh = fakeGitHub(state);
  const read = await readBoardItems(depsOf(gh), PRIMARY);
  assert.equal(read.items.length, 120);
  assert.equal(new Set(read.items.map((i) => i.content.number)).size, 120);
  assert.equal(read.truncated, false);
  assert.deepEqual(read.ref, { url: PRIMARY, id: state.projectId, owner: 'raidenyn-shadow', number: 1 });
  assert.equal(read.readme, 'the readme');
  assert.equal(read.items[0]!.status?.name, 'Backlog');
  assert.equal(read.items[0]!.content.repository.nameWithOwner, REPO);
  const pages = gh.calls.filter((call) => call.includes('items(first:'));
  assert.equal(pages.length, 2);
  assert.match(pages[0]!, /items\(first: 100, after: \$cursor\)/);
  assert.doesNotMatch(pages[0]!, /cursor=cursor-/);
  assert.match(pages[1]!, /cursor=cursor-100/);
});

test('readBoardItems marks a board truncated when a nested list holds more entries than its page', async () => {
  const state = boardState();
  state.item.issue.assignees = Array.from({ length: 11 }, (_, i) => `u${i}`);
  const read = await readBoardItems(depsOf(fakeGitHub(state)), PRIMARY);
  assert.equal(read.truncated, true);
  assert.equal(read.items[0]!.content.assignees.totalCount, 11);
  assert.equal(read.items[0]!.content.assignees.nodes.length, 10);
});

test('readBoardItems names only the milestones that hold an item, each with its own repository', async () => {
  const state = boardState();
  state.item.issue.milestone = { number: 7, state: 'OPEN' };
  state.boards[0]!.items.push(
    fakeItem(2, { issue: { repository: 'other/repo', milestone: { number: 7, state: 'CLOSED' } } }),
  );
  state.boards[0]!.items.push(fakeItem(3));
  state.milestones[REPO] = [
    { number: 7, title: 'v7', state: 'open' },
    { number: 8, title: 'unrelated', state: 'open' },
  ];
  state.milestones['other/repo'] = [{ number: 7, title: 'ship 7', state: 'closed' }];
  const read = await readBoardItems(depsOf(fakeGitHub(state)), PRIMARY);
  assert.deepEqual(read.milestones, [
    { title: 'v7', open: true },
    { title: 'ship 7', open: false },
  ]);
});

test('readBoardItems finds a milestone title on a later page', async () => {
  const state = boardState();
  state.item.issue.milestone = { number: 101, state: 'OPEN' };
  state.milestones[REPO] = Array.from({ length: 101 }, (_, i) => ({
    number: i + 1,
    title: `m${i + 1}`,
    state: i + 1 === 101 ? 'open' : 'closed',
  }));
  const gh = fakeGitHub(state);
  const read = await readBoardItems(depsOf(gh), PRIMARY);
  assert.deepEqual(read.milestones, [{ title: 'm101', open: true }]);
  const pages = gh.calls.filter((call) => call.includes('/milestones?'));
  assert.equal(pages.length, 2);
  assert.match(pages[0]!, /page=1/);
  assert.match(pages[1]!, /page=2/);
});

test('readBoardItems reports pull request and draft items without making them items', async () => {
  const state = boardState();
  state.boards[0]!.items.push(fakeItem(2, { type: 'PULL_REQUEST', issue: { repository: 'other/repo' } }));
  state.boards[0]!.items.push(fakeItem(3, { type: 'DRAFT_ISSUE' }));
  const read = await readBoardItems(depsOf(fakeGitHub(state)), PRIMARY);
  assert.deepEqual(
    read.items.map((i) => i.content.number),
    [1],
  );
  assert.deepEqual(read.others, [
    { id: 'PVTI_item_2', type: 'PULL_REQUEST', isArchived: false, repo: 'other/repo', number: 2 },
    { id: 'PVTI_item_3', type: 'DRAFT_ISSUE', isArchived: false, repo: null, number: null },
  ]);
});

test('readBoardItems skips a null node of a page', async () => {
  const facts = JSON.parse(fixture('reread.json')).data.repository.issue;
  const { projectItems: _items, ...content } = facts;
  const node = {
    id: 'PVTI_null_page',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'Backlog', updatedAt: '2026-12-13T04:19:46Z' },
    phase: null,
    runPhase: null,
    attempt: null,
    runThread: null,
    content,
  };
  const page = JSON.stringify({
    data: {
      owner: {
        projectV2: {
          readme: 'r',
          items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [null, node] },
        },
      },
    },
  });
  const gh = fakeCaller([
    [ID_QUERY, { stdout: ID_ANSWER }],
    [FIELDS_QUERY, { stdout: fieldsAnswer(fixture('fields.json')) }],
    [/^api graphql /, { stdout: page }],
  ]);
  const read = await readBoardItems(depsOf(gh), PRIMARY);
  assert.deepEqual(
    read.items.map((i) => i.content.number),
    [1],
  );
  assert.deepEqual(read.others, []);
});

test('readBoardItems carries the board fields, or the whole-board gap', async () => {
  const fields = (await readBoardItems(depsOf(fakeGitHub(boardState())), PRIMARY)).fields;
  assert.ok('status' in fields);
  const state = boardState({ fields: [] });
  const broken = await readBoardItems(depsOf(fakeGitHub(state)), PRIMARY);
  assert.ok('gap' in broken.fields);
});

test('readComments reads the issue comments and postComment returns the new id', async () => {
  const state = boardState();
  state.issueComments[issueKey(REPO, 1)] = [{ id: 5, author: 'o', body: 'hi', createdAt: NOW }];
  const gh = fakeGitHub(state);
  const deps = depsOf(gh);
  assert.deepEqual(await readComments(deps, REPO, 1), [{ id: 5, author: 'o', body: 'hi', createdAt: NOW }]);
  assert.equal(await postComment(deps, REPO, 1, 'Question from the task thread.'), 6);
  assert.deepEqual(gh.writes(), [`issue comment 1 --repo ${REPO} --body-file -`]);
  const after = await readComments(deps, REPO, 1);
  assert.deepEqual(
    after!.map((c) => c.id),
    [5, 6],
  );
  assert.equal(after!.at(-1)!.body, 'Question from the task thread.');
});

test('readComments follows the pages and is null when a page cannot be read', async () => {
  const failed = fakeCaller([[/\/comments/, { code: 1, stderr: 'HTTP 500' }]]);
  assert.equal(await readComments(depsOf(failed), REPO, 1), null);
  const notJson = fakeCaller([[/\/comments/, { stdout: 'not json' }]]);
  assert.equal(await readComments(depsOf(notJson), REPO, 1), null);
  const first = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, body: 'x', user: { login: 'a' } }));
  const second = [{ id: 101, body: 'last', user: { login: 'a' }, created_at: NOW }];
  const paged = fakeCaller([
    [/\/comments\?per_page=100&page=1$/, { stdout: JSON.stringify(first) }],
    [/\/comments\?per_page=100&page=2$/, { stdout: JSON.stringify(second) }],
  ]);
  const all = await readComments(depsOf(paged), REPO, 1);
  assert.equal(all?.length, 101);
  assert.equal(all?.at(-1)?.id, 101);
  assert.equal(paged.calls.length, 2);
  const brokenSecond = fakeCaller([
    [/\/comments\?per_page=100&page=1$/, { stdout: JSON.stringify(first) }],
    [/\/comments\?per_page=100&page=2$/, { code: 1, stderr: 'HTTP 500' }],
  ]);
  assert.equal(await readComments(depsOf(brokenSecond), REPO, 1), null);
});

test('readComments keeps the comments it can decode and a missing author as empty', async () => {
  const body = [
    { body: 'no id' },
    { id: 2, body: 'b', user: { login: 'a' }, created_at: NOW },
    { id: 3, body: 'c', created_at: NOW },
  ];
  const gh = fakeCaller([[/\/comments/, { stdout: JSON.stringify(body) }]]);
  assert.deepEqual(await readComments(depsOf(gh), REPO, 1), [
    { id: 2, author: 'a', body: 'b', createdAt: NOW },
    { id: 3, author: '', body: 'c', createdAt: NOW },
  ]);
});

test('readLabelEvents maps the label events and is null when unreadable or a full page', async () => {
  const state = boardState();
  state.labelEvents[issueKey(REPO, 1)] = [
    { actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: NOW },
    { actor: 'o', label: 'blocked', action: 'unlabeled', createdAt: NOW },
  ];
  const gh = fakeGitHub(state);
  assert.deepEqual(await readLabelEvents(depsOf(gh), REPO, 1), state.labelEvents[issueKey(REPO, 1)]);
  state.labelEventsBroken = [issueKey(REPO, 1)];
  assert.equal(await readLabelEvents(depsOf(gh), REPO, 1), null);
  const full = Array.from({ length: 100 }, () => ({
    event: 'labeled',
    actor: { login: 'a' },
    label: { name: 'blocked' },
    created_at: NOW,
  }));
  assert.equal(
    await readLabelEvents(depsOf(fakeCaller([[/\/events/, { stdout: JSON.stringify(full) }]])), REPO, 1),
    null,
  );
  const mixed = [
    { event: 'assigned', actor: { login: 'a' }, created_at: NOW },
    { event: 'labeled', actor: { login: 'a' }, label: { name: 'blocked' }, created_at: NOW },
  ];
  assert.deepEqual(
    await readLabelEvents(depsOf(fakeCaller([[/\/events/, { stdout: JSON.stringify(mixed) }]])), REPO, 1),
    [{ actor: 'a', label: 'blocked', action: 'labeled', createdAt: NOW }],
  );
});

test('the label writes are recorded by the fake and change the issue', async () => {
  const state = boardState();
  const gh = fakeGitHub(state);
  const deps = depsOf(gh);
  await createLabel(deps, REPO, 'blocked');
  await addLabel(deps, REPO, 1, 'blocked');
  assert.deepEqual(state.item.issue.labels, ['blocked']);
  await removeLabel(deps, REPO, 1, 'blocked');
  assert.deepEqual(state.item.issue.labels, []);
  assert.deepEqual(gh.writes(), [
    `label create blocked --repo ${REPO}`,
    `issue edit 1 --repo ${REPO} --add-label blocked`,
    `issue edit 1 --repo ${REPO} --remove-label blocked`,
  ]);
  await assert.rejects(createLabel(deps, REPO, 'blocked'), /already exists/);
});

const HOOK: Hook = {
  id: null,
  name: 'web',
  active: true,
  events: ['issues', 'pull_request'],
  url: 'https://example.test/api/hooks/wf-project-conductor-tick.github/token',
  contentType: 'json',
  secret: 's3cret',
};

test('readHooks reads the hooks and writeHook creates and updates one', async () => {
  const state = boardState();
  const gh = fakeGitHub(state);
  const deps = depsOf(gh);
  assert.deepEqual(await readHooks(deps, REPO), []);
  assert.equal(await writeHook(deps, REPO, HOOK), 'ok');
  const [created] = (await readHooks(deps, REPO)) as Hook[];
  assert.deepEqual(created, {
    id: 1,
    name: 'web',
    active: true,
    events: ['issues', 'pull_request'],
    url: HOOK.url,
    contentType: 'json',
  });
  assert.equal('secret' in created!, false);
  assert.equal(await writeHook(deps, REPO, { ...HOOK, id: 1, events: ['issues'] }), 'ok');
  assert.deepEqual(((await readHooks(deps, REPO)) as Hook[])[0]!.events, ['issues']);
  assert.deepEqual(gh.writes(), [
    `api -X POST repos/${REPO}/hooks --input -`,
    `api -X PATCH repos/${REPO}/hooks/1 --input -`,
  ]);
  assert.equal(
    gh.calls.some((call) => call.includes('s3cret')),
    false,
    'the secret travels in the body, never in the arguments',
  );
});

test('readHooks and writeHook answer forbidden when the agent is no admin', async () => {
  const state = boardState();
  state.hookAccess[REPO] = 'none';
  const deps = depsOf(fakeGitHub(state));
  assert.equal(await readHooks(deps, REPO), 'forbidden');
  assert.equal(await writeHook(deps, REPO, HOOK), 'forbidden');
});

test('rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2', async () => {
  const body = fixture('reread.json').replace('"attempt": null', '"attempt": { "number": 2.0 }');
  const gh = fakeCaller([[/^api graphql /, { stdout: body }]]);
  const { items } = await rereadIssue(gh, REPO, 1, PROJECT);
  assert.equal(String(items[0]!.attempt?.number), '2');
});
