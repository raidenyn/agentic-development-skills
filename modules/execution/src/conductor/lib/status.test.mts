import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  fakeGitHub,
  issueKey,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import { readBoardItems } from './board.mts';
import type { BoardRead, Deps, IssueComment, ParkedEntry, RunInfo, StatusRead } from './conductor.types.mts';
import { openQuestion, parkedItems, redactHookUrls, statusText, tickResults, tickText } from './status.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const AGENT = 'agent-bot';
const CLOCK = '2026-12-13T07:00:00.000Z';
const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'boardThread: thread-a',
  '```',
].join('\n');
const QUESTION = 'Question from the task thread.';
const ANSWER = 'Answer from the task thread.';
const STOP = 'Run stopped by the conductor.';
const RESTART = 'Run restarted by the conductor.';
const PARKED = `${QUESTION}\nResume in phase: implement.\n\nParked: no iPhone is reachable.\nWhich screen?\n`;
const PLAIN = `${QUESTION}\nResume in phase: implement.\n\nWhich screen?\n`;

const comment = (id: number, body: string, author = AGENT, createdAt = CLOCK): IssueComment => ({
  id,
  author,
  body,
  createdAt,
});

/** A board naming this server, with issue 7 claimed at attempt 1, blocked, in Run phase implement. */
function state(): FakeBoardState {
  const s = boardState({ readme: README });
  s.item.issue.number = 7;
  s.item.issue.state = 'OPEN';
  s.item.issue.assignees = [AGENT];
  s.item.fields.attempt = { number: 1 };
  s.item.fields.runPhase = { name: 'implement' };
  s.item.issue.labels = ['blocked'];
  return s;
}

const boardUrl = (s: FakeBoardState): string => `https://github.com/users/${s.repo.owner}/projects/1`;

/** The environment id file; every other path is read from disk. */
async function readFileAt(path: string): Promise<string> {
  if (path === '/t3/userdata/environment-id') return 'env-1\n';
  return readFile(path, 'utf8');
}

/** The world one parked read runs in: the issue's comments and the store the run records live in. */
function world(s: FakeBoardState = state(), runs: RunInfo[] = []) {
  const store = fakeKeyStore();
  const deps: Deps = {
    gh: fakeGitHub(s),
    git: fakeCaller([]),
    t3: fakeCaller([]),
    readFile: readFileAt,
    now: fakeClock(CLOCK),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: 'modules/execution/skills/project-conductor/templates',
  };
  const io = { store, runs: async (): Promise<RunInfo[]> => runs };
  return { s, deps, store, io };
}

/** The issue's comments as the fake GitHub serves them. */
function comments(s: FakeBoardState, ...bodies: string[]): void {
  s.issueComments[issueKey(REPO, 7)] = bodies.map((body, i) => ({
    id: i + 1,
    author: AGENT,
    body,
    createdAt: `2026-12-13T06:59:0${i}Z`,
  }));
}

const readOf = (w: ReturnType<typeof world>): Promise<BoardRead> => readBoardItems(w.deps, boardUrl(w.s));

/** The parked entries of the issue as the reads give them. */
async function parked(w: ReturnType<typeof world>, io = w.io): Promise<ParkedEntry[]> {
  return (await parkedItems(w.deps, await readOf(w), io)).parked;
}

test('a plain question is not parked, and neither is a Parked line further down', async () => {
  const plain = world();
  comments(plain.s, PLAIN);
  assert.deepEqual(await parked(plain), []);

  const lower = world();
  comments(lower.s, `${QUESTION}\nResume in phase: implement.\n\nWhich screen?\nParked: no iPhone is reachable.\n`);
  assert.deepEqual(await parked(lower), []);
});

test('a parked question lists its reason and the phase it resumes in', async () => {
  const w = world();
  comments(w.s, PARKED);
  assert.deepEqual(await parked(w), [
    { issue: `${REPO}#7`, attempt: 1, reason: 'no iPhone is reachable', phase: 'implement', takenOver: false },
  ]);
  // An empty Run phase resumes in plan; Run phase care resumes in care.
  w.s.item.fields.runPhase = null;
  const read = await readOf(w);
  assert.deepEqual((await parkedItems(w.deps, read, w.io)).parked[0]?.phase, 'plan');
  w.s.item.fields.runPhase = { name: 'care' };
  const care = await readOf(w);
  assert.deepEqual((await parkedItems(w.deps, care, w.io)).parked[0]?.phase, 'care');
});

test('no final full stop reads the same reason, while no reason at all is not parked', async () => {
  const noStop = world();
  comments(noStop.s, `${QUESTION}\nResume in phase: implement.\n\nParked: no iPhone is reachable\nWhich screen?\n`);
  assert.equal((await parked(noStop))[0]?.reason, 'no iPhone is reachable');

  const empty = world();
  comments(empty.s, `${QUESTION}\nResume in phase: implement.\n\nParked: .\nWhich screen?\n`);
  assert.deepEqual(await parked(empty), []);

  const blank = world();
  comments(blank.s, `${QUESTION}\nResume in phase: implement.\n\nParked: \nWhich screen?\n`);
  assert.deepEqual(await parked(blank), []);
});

for (const [label, body] of [
  ['answer', `${ANSWER}\n> Use the phone.\n`],
  ['stop', `${STOP}\nReason: blocked.\n`],
  ['started restart', `${RESTART}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner\n`],
] as const) {
  test(`${label} since the parked question leaves the item not parked`, async () => {
    const w = world();
    comments(w.s, PARKED, body);
    assert.deepEqual(await parked(w), []);
  });
}

test('another account posts the question: the item is not parked', async () => {
  const w = world();
  w.s.issueComments[issueKey(REPO, 7)] = [comment(1, PARKED, 'someone-else')];
  assert.deepEqual(await parked(w), []);
});

test('labels that overflow the board read are read whole: parked only when blocked is among them', async () => {
  const w = world();
  comments(w.s, PARKED);
  const read = await readOf(w);
  const item = read.items[0]!;
  // The one-page board read hid the label; the issue itself still holds it.
  item.content.labels = { totalCount: 3, nodes: [{ name: 'bug' }] };
  assert.equal((await parkedItems(w.deps, read, w.io)).parked.length, 1);

  w.s.item.issue.labels = ['bug'];
  assert.deepEqual((await parkedItems(w.deps, read, w.io)).parked, []);
});

test('a takeover record for the current attempt makes the item taken over, never parked', async () => {
  const w = world();
  comments(w.s, PARKED, 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.\n');
  assert.deepEqual(await parked(w), [{ issue: `${REPO}#7`, attempt: 1, takenOver: true }]);
  // A record for another attempt is no record of this one.
  comments(w.s, PARKED, 'Taken over by the owner.\nAttempt: 2.\nRun: run-2.\n');
  assert.equal((await parked(w))[0]?.reason, 'no iPhone is reachable');
});

test('the owner mark in the run record makes the item taken over, and is unseen when records cannot be read', async () => {
  const w = world(state(), [
    {
      id: 'run-1',
      key: `${REPO}#7 attempt 1 ready x`,
      title: `${REPO}#7 attempt 1`,
      status: 'cancelled',
      tags: [],
      startedAt: CLOCK,
    },
  ]);
  comments(w.s, PARKED);
  w.store.values.set('project-conductor/run/run-1', {
    board: boardUrl(w.s),
    repo: REPO,
    issue: 7,
    attempt: 1,
    launchKey: `${REPO}#7 attempt 1`,
    acquired: [],
    isRestart: false,
    claim: 'complete',
    outcome: 'cancelled',
    ownerCancel: true,
  });
  assert.deepEqual(await parked(w), [{ issue: `${REPO}#7`, attempt: 1, takenOver: true }]);
  // The board alone shows the question, and says the records could not be read.
  const boardOnly = await parkedItems(w.deps, await readOf(w), null);
  assert.deepEqual(boardOnly.parked, [
    { issue: `${REPO}#7`, attempt: 1, reason: 'no iPhone is reachable', phase: 'implement', takenOver: false },
  ]);
});

/** A status read with every list empty and the board naming this server. */
function status(over: Partial<StatusRead> = {}): StatusRead {
  return {
    board: 'https://github.com/users/u/projects/1',
    ours: true,
    held: false,
    runs: [],
    parked: [],
    gaps: [],
    triggers: [],
    refused: [],
    ...over,
  };
}

test('the status text lists the runs, the parked tasks and the taken-over ones', () => {
  const text = statusText(
    status({
      runs: [{ id: 'run-1', state: 'running', name: `${REPO}#7 attempt 1` }],
      parked: [
        { issue: `${REPO}#7`, attempt: 1, reason: 'no iPhone', phase: 'implement', takenOver: false },
        { issue: `${REPO}#9`, attempt: 2, takenOver: true },
      ],
      gaps: ['The board has no Run thread field.'],
    }),
  );
  assert.match(text, /board: https:\/\/github\.com\/users\/u\/projects\/1/);
  assert.match(text, /this server: yes/);
  assert.match(text, /- run-1 running raidenyn-shadow\/conductor-workflow-scratch#7 attempt 1/);
  assert.match(text, /- raidenyn-shadow\/conductor-workflow-scratch#7 attempt 1: no iPhone; resumes in implement/);
  assert.match(text, /taken over:[\s\S]*- raidenyn-shadow\/conductor-workflow-scratch#9 attempt 2/);
  assert.match(text, /- The board has no Run thread field\./);
  assert.doesNotMatch(text, /skipped:/);
  assert.doesNotMatch(text, /planning item/);
});

test('a status with no run list says so and still lists the parked tasks', () => {
  const text = statusText(
    status({
      runs: [],
      noRunList: 'the server gave no run list',
      parked: [
        { issue: `${REPO}#7`, attempt: 1, reason: 'no watch is reachable', phase: 'implement', takenOver: false },
      ],
    }),
  );
  assert.match(text, /the server gave no run list/);
  assert.match(
    text,
    /- raidenyn-shadow\/conductor-workflow-scratch#7 attempt 1: no watch is reachable; resumes in implement/,
  );
  assert.match(text, /the run records could not be read/);
});

test('a status whose records cannot be read says so, and a board of another server says that', () => {
  const text = statusText(status({ noRecords: 'the store could not be read' }));
  assert.match(text, /the run records could not be read/);
  assert.match(text, /taken over:\n- not read: the store could not be read/);
  assert.match(statusText(status({ ours: false })), /this server: no$/m);
  assert.match(statusText(status({ ours: false, held: true })), /this server: no \(held\)/);
});

test('a hook URL is redacted in the status text', () => {
  const text = statusText(
    status({
      triggers: ['hook https://example.test/api/hooks/wf-project-conductor-tick.github/secret-token is inactive'],
    }),
  );
  assert.match(text, /\[redacted\]/);
  assert.doesNotMatch(text, /secret-token/);
});

test('redactHookUrls keeps the path and hides the token of every hook URL', () => {
  const line = 'a https://h.test/api/hooks/wf-project-conductor-tick.github/tok b /api/hooks/wf-x.y/t2 c';
  const out = redactHookUrls(line);
  assert.doesNotMatch(out, /tok\b|t2\b/);
  assert.match(out, /wf-project-conductor-tick\.github\/\[redacted\]/);
  assert.match(out, /^a https:\/\/h\.test\/api\/hooks\/wf-project-conductor-tick\.github\/\[redacted\] b /);
});

test('a tick’s board results are its RunEnd’s results, and the board lines are printed for that shape', () => {
  const results = [
    {
      board: 'https://github.com/users/u/projects/1',
      phases: ['parked'],
      gaps: ['The board has no Run thread field.'],
      notes: ['parked: o/r#7 resumes in implement'],
      start: { started: [], report: [{ issue: 'o/r#8', started: false, reason: 'no free slot' }] },
    },
  ];
  const read = { outcome: 'completed', results };
  assert.deepEqual(tickResults(read), results);
  assert.deepEqual(tickResults(results), results);
  assert.equal(tickResults({ outcome: 'skipped', reason: 'not a POST' }), null);
  const text = tickText(read);
  assert.match(text, /board https:\/\/github\.com\/users\/u\/projects\/1/);
  assert.match(text, /gap: The board has no Run thread field\./);
  assert.match(text, /parked: o\/r#7 resumes in implement/);
  assert.match(text, /not started o\/r#8: no free slot/);
});

test('openQuestion reads the ask title, or an empty string when absent or not a string', async () => {
  const t3 = fakeCaller([
    [
      /^workflow questions --json$/,
      {
        stdout: JSON.stringify([
          {
            runId: 'run-1',
            name: 'ask-1',
            request: { title: 'Question from o/r#7 attempt 1', choices: ['answer', 'take over'] },
          },
          { runId: 'run-2', name: 'ask-2', request: { choices: ['stop'] } },
          { runId: 'run-3', name: 'ask-3', request: { title: 7, choices: [] } },
        ]),
      },
    ],
  ]);
  assert.deepEqual(await openQuestion(t3, 'run-1'), {
    name: 'ask-1',
    title: 'Question from o/r#7 attempt 1',
    choices: ['answer', 'take over'],
  });
  assert.deepEqual(await openQuestion(t3, 'run-2'), { name: 'ask-2', title: '', choices: ['stop'] });
  assert.deepEqual(await openQuestion(t3, 'run-3'), { name: 'ask-3', title: '', choices: [] });
});

test('Minor 5: a parked task in Run phase care resumes in care in the status text', () => {
  const text = statusText(
    status({
      parked: [{ issue: `${REPO}#7`, attempt: 1, reason: 'no iPhone', phase: 'care', takenOver: false }],
    }),
  );
  assert.match(text, /- raidenyn-shadow\/conductor-workflow-scratch#7 attempt 1: no iPhone; resumes in care/);
});

test('a parked question with CRLF line ends lists its reason', async () => {
  const w = world();
  comments(w.s, PARKED.replaceAll('\n', '\r\n'));
  assert.equal((await parked(w))[0]?.reason, 'no iPhone is reachable');
});

test('an item whose comments or cut labels cannot be read is never listed as parked', async () => {
  const w = world();
  comments(w.s, PARKED);
  const read = await readOf(w);
  const gh = w.deps.gh;
  w.deps.gh = async () => ({ code: 1, stdout: '', stderr: 'HTTP 502', timedOut: false });
  const failing = {
    ...w.deps,
    gh: ((args, opts) => (args[1] === 'user' ? gh(args, opts) : w.deps.gh(args, opts))) as Deps['gh'],
  };
  const unreadable = { parked: [], unreadable: [`${REPO}#7`] };
  const { noRecords: _, ...comment } = await parkedItems(failing, read, w.io);
  assert.deepEqual(comment, unreadable);
  read.items[0]!.content.labels = { totalCount: 3, nodes: [{ name: 'blocked' }] };
  const { noRecords: __, ...label } = await parkedItems(failing, read, w.io);
  assert.deepEqual(label, unreadable);
});
