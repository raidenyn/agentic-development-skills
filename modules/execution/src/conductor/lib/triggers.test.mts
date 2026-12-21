import assert from 'node:assert/strict';
import { test } from 'node:test';
import { README, boardWorld, type BoardWorld } from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeItem } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type { BoardEnd, BoardRead, RunInfo, ThreadState, TriggerRead } from './conductor.types.mts';
import { ORIGIN_KEY, TRIGGERS_PREFIX } from './hooks.mts';
import { boardEnded, checkTriggers, missedEvents, triggerRead, triggerText } from './triggers.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const READY = '2026-12-13T04:19:46Z';
const CLOCK = '2026-12-13T07:00:00.000Z';
const AGENT = 'agent-bot';

/** A board whose one item sits in a closed milestone and holds no work. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
  w.state.item.fields.status = { name: 'Done', updatedAt: READY };
  w.state.milestones[REPO] = [{ number: 1, title: 'M1', state: 'closed' }];
  return w;
}

const readOf = (w: BoardWorld): Promise<BoardRead> => readBoardItems(w.deps, BOARD);

/** The end-of-board read: the agent's login and the states of the board's threads. */
function endRead(threads: [string, ThreadState][] = []): BoardEnd {
  return { agent: AGENT, threads: new Map(threads) };
}

/** One unfinished run of the board, named by its key and title. */
function unfinished(issue: number): RunInfo {
  return {
    id: `run-${issue}`,
    key: `${REPO}#${issue} attempt 1 ready ${READY}`,
    title: `${REPO}#${issue} attempt 1`,
    status: 'waiting',
    tags: [BOARD],
    startedAt: CLOCK,
  };
}

test('a board ends when every milestone holding an item is closed and no open issue is held', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
});

test('a board with no milestone holding an item has not ended', async () => {
  const w = world();
  w.state.item.issue.milestone = null;
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('Milestone reopened: the board conducts again', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
  w.state.item.issue.milestone = { number: 1, state: 'OPEN' };
  w.state.milestones[REPO] = [{ number: 1, title: 'M1', state: 'open' }];
  w.state.item.fields.status = { name: 'Ready', updatedAt: READY };
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('Open issue still assigned', async () => {
  const w = world();
  w.state.item.issue.assignees = [AGENT];
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('an assignment to another account holds no board open', async () => {
  const w = world();
  w.state.item.issue.assignees = ['someone-else'];
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
});

test('a live Run thread holds the board; a settled one does not', async () => {
  const w = world();
  w.state.item.fields.runThread = { text: 'thread-1' };
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'live']])), false);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'unknown']])), false);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'settled']])), true);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'archived']])), true);
});

test('an unfinished run of a board issue holds the board open', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [unfinished(1)], endRead()), false);
  const ended: RunInfo = { ...unfinished(1), status: 'stopped', endedAt: CLOCK };
  assert.equal(boardEnded(await readOf(w), [ended], endRead()), true);
});

test('a closed issue holds nothing open', async () => {
  const w = world();
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = CLOCK;
  w.state.item.issue.assignees = [AGENT];
  w.state.item.fields.runThread = { text: 'thread-1' };
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'live']])), true);
});

test('a second item of a still-open milestone keeps the board open', async () => {
  const w = world();
  w.state.milestones[REPO] = [
    { number: 1, title: 'M1', state: 'closed' },
    { number: 2, title: 'M2', state: 'open' },
  ];
  w.state.boards[0]!.items.push(
    fakeItem(2, { issue: { milestone: { number: 2, state: 'OPEN' }, body: '<!-- task: o/rfc/m/2 -->' } }),
  );
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

// ---- Hook registration's trigger check and the missed-event diagnosis (tasks.md 8.6) ----

const ORIGIN = 'https://conductor.test';
const PATH = '/api/hooks/wf-project-conductor-tick.github/hook-token';
const CONDUCTOR = '/installed/project-conductor/conductor.mjs';
const GOOD = 'triggers: [T3.every("10 minutes"), T3.webhook("github", { key })]';
const NO_TIMER = 'triggers: [T3.webhook("github", { key })]';
const NOW = new Date('2026-12-13T07:00:00.000Z');

/** A board that names this server, with the agent as an admin of its one repository. */
function triggerWorld(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.state.hookAccess[w.state.repo.nameWithOwner] = 'admin';
  return w;
}

const repoOf = (w: BoardWorld): string => w.state.repo.nameWithOwner;
const urlOf = (w: BoardWorld): string => `https://github.com/users/${w.state.repo.owner}/projects/1`;

/** The installed tick's declaration, as the check reads it; `null` for no installed file. */
function installed(w: BoardWorld, text: string | null, reinstall?: () => Promise<string[]>): string[] {
  const inner = w.deps.readFile;
  const calls: string[] = [];
  w.deps.readFile = (path: string) => {
    if (path !== CONDUCTOR) return inner(path);
    calls.push(path);
    return text === null
      ? Promise.reject(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }))
      : Promise.resolve(text);
  };
  w.deps.installed = {
    dir: '/installed',
    reinstall: async () => {
      if (reinstall === undefined) throw new Error('no reinstall was arranged');
      return reinstall();
    },
  };
  return calls;
}

/** The world with a hook of this server's path on `origin`, as an earlier registration left it. */
function withHook(w: BoardWorld, origin = ORIGIN, over: { active?: boolean; events?: string[] } = {}): void {
  w.state.repoHooks[repoOf(w)] = [
    {
      id: 3,
      name: 'web',
      active: over.active ?? true,
      events: over.events ?? ['issues', 'pull_request'],
      config: { url: `${origin}${PATH}`, content_type: 'json' },
    },
  ];
}

const check = (w: BoardWorld, repair = false) => checkTriggers(w.deps, w.store, urlOf(w), { repair });

const triggerKeys = (w: BoardWorld): string[] =>
  [...w.store.values.keys()].filter((k) => k.startsWith(TRIGGERS_PREFIX));

test('Read-only check: the same findings and no store entry', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  withHook(w);
  const readOnly = await checkTriggers(w.deps, w.store, urlOf(w), { repair: false, readOnly: true });
  assert.deepEqual(triggerKeys(w), []);
  const normal = await check(w);
  assert.deepEqual(readOnly.findings, normal.findings);
  assert.equal(readOnly.findings.find((f) => f.repo === repoOf(w))?.state, 'ok');
});

test('Read-only check: an existing entry is unchanged', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  withHook(w);
  const entry = { ownerStep: true, lastCheck: '2026-12-13T06:00:00.000Z' };
  w.store.values.set(`${TRIGGERS_PREFIX}${repoOf(w)}`, { ...entry });
  await checkTriggers(w.deps, w.store, urlOf(w), { repair: false, readOnly: true });
  assert.deepEqual(w.store.values.get(`${TRIGGERS_PREFIX}${repoOf(w)}`), entry);
});

test('an outstanding owner step is named', async () => {
  const blind = triggerWorld();
  installed(blind, GOOD);
  blind.state.hookAccess[repoOf(blind)] = 'none';
  blind.store.values.set(`${TRIGGERS_PREFIX}${repoOf(blind)}`, { ownerStep: true });
  const text = (await check(blind)).findings.find((f) => f.repo === repoOf(blind))?.text ?? '';
  assert.match(text, /outstanding owner step/);

  const plain = triggerWorld();
  installed(plain, GOOD);
  plain.state.hookAccess[repoOf(plain)] = 'none';
  const plainText = (await check(plain)).findings.find((f) => f.repo === repoOf(plain))?.text ?? '';
  assert.doesNotMatch(plainText, /outstanding owner step/);
  assert.match(plainText, /this server cannot read its hooks/);

  const confirmed = triggerWorld();
  installed(confirmed, GOOD);
  confirmed.state.hookAccess[repoOf(confirmed)] = 'none';
  confirmed.store.values.set(`${TRIGGERS_PREFIX}${repoOf(confirmed)}`, { ownerStep: false, confirmed: true });
  const done = (await check(confirmed)).findings.find((f) => f.repo === repoOf(confirmed))?.text ?? '';
  assert.match(done, /confirmed by the owner and not verified/);

  const readable = triggerWorld();
  installed(readable, GOOD);
  readable.store.values.set(`${TRIGGERS_PREFIX}${repoOf(readable)}`, { ownerStep: true });
  const absent = (await check(readable)).findings.find((f) => f.repo === repoOf(readable));
  assert.equal(absent?.state, 'missing');
  assert.match(absent?.text ?? '', /outstanding owner step/);

  readable.hookPaths.length = 0;
  const pathless = (await check(readable)).findings.find((f) => f.repo === repoOf(readable));
  assert.match(
    pathless?.text ?? '',
    /no hook path yet.*outstanding owner step|outstanding owner step.*no hook path yet/,
  );
});

test('the installed tick triggers: the timer and the github hook are compared, with install as the remedy', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  const ok = await check(w);
  assert.deepEqual(ok.findings[0]?.state, 'ok');
  assert.match(ok.findings[0]?.text ?? '', /timer/);

  const missing = triggerWorld();
  installed(missing, NO_TIMER);
  const report = await check(missing);
  assert.equal(report.findings[0]?.state, 'differing');
  assert.match(report.findings[0]?.text ?? '', /timer/);
  assert.match(report.findings[0]?.text ?? '', /install/);
});

test('Timer trigger missing, owner check: the workflow files are installed again and the report says so', async () => {
  const w = triggerWorld();
  let reinstalled = 0;
  installed(w, NO_TIMER, async () => {
    reinstalled += 1;
    return ['project-conductor/conductor.mjs'];
  });
  const report = await check(w, true);
  assert.equal(reinstalled, 1);
  assert.match(report.repaired ?? '', /installed again/);
  assert.match(report.repaired ?? '', /restart the T3 server/);
});

test('Board renamed before the repair: nothing is installed', async () => {
  const w = triggerWorld();
  let reinstalled = 0;
  installed(w, NO_TIMER, async () => {
    reinstalled += 1;
    return [];
  });
  // The check's own board read is the items query; the repair's fresh read is the readme query.
  w.state.hooks = {
    readme: (state) => {
      state.readme = README.replace('server:env-1', 'server:env-2');
    },
  };
  const report = await check(w, true);
  assert.equal(reinstalled, 0);
  assert.match(report.repaired ?? '', /no longer names this server/);
});

test('Missing webhook trigger on the owner command: the report names every repository to register again', async () => {
  const w = triggerWorld();
  w.hookPaths.length = 0;
  installed(w, NO_TIMER, async () => {
    w.hookPaths.push({ workflow: 'project-conductor-tick', name: 'github', path: PATH });
    return [];
  });
  const report = await check(w, true);
  assert.match(report.repaired ?? '', /installed again/);
  assert.equal(report.notices.length, 1);
  assert.match(report.notices[0] ?? '', /cli\.mjs register-hook --board /);
  assert.ok((report.notices[0] ?? '').includes(repoOf(w)));
});

test('Right path, wrong origin: the check reports it as differing, with register-hook as the remedy', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  withHook(w, 'https://other.test');
  const report = await check(w);
  const finding = report.findings.find((entry) => entry.repo === repoOf(w));
  assert.equal(finding?.state, 'differing');
  assert.match(finding?.text ?? '', /register-hook/);
  assert.match(finding?.text ?? '', /another origin or token/);
  assert.equal((finding?.text ?? '').includes('hook-token'), false);
});

test('a repository with no hook at all is reported as missing, with register-hook as the remedy', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  const report = await check(w);
  const finding = report.findings.find((entry) => entry.repo === repoOf(w));
  assert.equal(finding?.state, 'missing');
  assert.match(finding?.text ?? '', /no hook posts to this server/);
  // The hook token stays out of every finding, since the tick journals them and copies them into its result.
  assert.equal(JSON.stringify(report.findings).includes('hook-token'), false);
});

test('with no origin recorded the check compares the path and reports the origin as not verified', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  withHook(w);
  const report = await check(w);
  const finding = report.findings.find((entry) => entry.repo === repoOf(w));
  assert.equal(finding?.state, 'unverified-origin');
  assert.match(finding?.text ?? '', /not verified/);
});

test('a hook that is inactive or missing the two events is reported as differing', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  withHook(w, ORIGIN, { active: false });
  assert.equal((await check(w)).findings.find((f) => f.repo === repoOf(w))?.state, 'differing');
  withHook(w, ORIGIN, { events: ['issues'] });
  assert.equal((await check(w)).findings.find((f) => f.repo === repoOf(w))?.state, 'differing');
});

test('a right hook clears an owner step, and an unreadable hook keeps it', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(`${TRIGGERS_PREFIX}${repoOf(w)}`, { ownerStep: true });
  withHook(w);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  assert.equal((await check(w)).findings.find((f) => f.repo === repoOf(w))?.state, 'ok');
  assert.equal((w.store.values.get(`${TRIGGERS_PREFIX}${repoOf(w)}`) as { ownerStep?: boolean }).ownerStep, false);

  const blind = triggerWorld();
  installed(blind, GOOD);
  blind.state.hookAccess[repoOf(blind)] = 'none';
  const unreadable = await check(blind);
  assert.equal(unreadable.findings.find((f) => f.repo === repoOf(blind))?.state, 'unreadable');
});

test('Owner confirmed without admin: reported confirmed and not verified, and a missed close in that repository is diagnosed', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.state.hookAccess[repoOf(w)] = 'none';
  w.store.values.set(`${TRIGGERS_PREFIX}${repoOf(w)}`, { ownerStep: false, confirmed: true });
  const report = await check(w);
  const finding = report.findings.find((entry) => entry.repo === repoOf(w));
  assert.equal(finding?.state, 'unreadable');
  assert.match(finding?.text ?? '', /confirmed by the owner/);

  // The confirmed hook takes part in the diagnosis: a close after the first conduct and the last check is missed.
  w.store.values.set(`${TRIGGERS_PREFIX}${repoOf(w)}`, {
    ownerStep: false,
    confirmed: true,
    lastCheck: '2026-12-13T06:00:00.000Z',
    firstConducted: '2026-12-13T05:00:00.000Z',
  });
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = '2026-12-13T06:30:00.000Z';
  const read = await triggerRead(w.store, await readBoardItems(w.deps, urlOf(w)), NOW);
  assert.deepEqual(missedEvents(read, NOW), [{ repo: repoOf(w), item: `${repoOf(w)}#${w.state.item.issue.number}` }]);
});

test('Busy repository, dead hook on another: only the dead repository close is diagnosed', () => {
  const read: TriggerRead = {
    events: [
      { repo: 'a/repo', item: 'a/repo#1', at: '2026-12-13T06:30:00.000Z' },
      { repo: 'b/repo', item: 'b/repo#2', at: '2026-12-13T06:40:00.000Z' },
    ],
    repos: [
      { repo: 'a/repo', lastDelivery: '2026-12-13T06:59:00.000Z', firstConducted: '2026-12-13T05:00:00.000Z' },
      { repo: 'b/repo', firstConducted: '2026-12-13T05:00:00.000Z' },
    ],
  };
  assert.deepEqual(missedEvents(read, NOW), [{ repo: 'b/repo', item: 'b/repo#2' }]);
});

test('events that do not count: a fresh close, one within 120 seconds of a delivery, and one of an owner-step hook', () => {
  const events = [
    { repo: 'a/repo', item: 'a/repo#1', at: '2026-12-13T06:55:00.000Z' },
    { repo: 'a/repo', item: 'a/repo#2', at: '2026-12-13T06:40:00.000Z' },
    { repo: 'a/repo', item: 'a/repo#3', at: '2026-12-13T06:45:00.000Z' },
    { repo: 'a/repo', item: 'a/repo#4', at: '2026-12-13T06:30:00.000Z' },
  ];
  const repos = [
    {
      repo: 'a/repo',
      lastDelivery: '2026-12-13T06:39:00.000Z',
      firstConducted: '2026-12-13T05:00:00.000Z',
    },
  ];
  // #1 is fresh, #2 came within 120 seconds of the last delivery, #4 is not after it; only #3 is missed.
  assert.deepEqual(
    missedEvents({ events, repos }, NOW).map((entry) => entry.item),
    ['a/repo#3'],
  );
  assert.deepEqual(missedEvents({ events, repos: [{ repo: 'a/repo', ownerStep: true }] }, NOW), []);
  // A close after the first conduct of the repository counts; one before a check was seen does not.
  assert.deepEqual(
    missedEvents({ events, repos: [{ repo: 'a/repo', firstConducted: '2026-12-13T06:44:00.000Z' }] }, NOW).map(
      (entry) => entry.item,
    ),
    ['a/repo#3'],
  );
  assert.deepEqual(
    missedEvents(
      {
        events,
        repos: [{ repo: 'a/repo', lastCheck: '2026-12-13T06:50:00.000Z', firstConducted: '2026-12-13T05:00:00.000Z' }],
      },
      NOW,
    ),
    [],
  );
  // A repository the bounds never saw decides nothing this tick.
  assert.deepEqual(missedEvents({ events, repos: [] }, NOW), []);
});

test('two events on one item: one before the last check does not hide a later undelivered one', () => {
  const events = [
    { repo: 'a/repo', item: 'a/repo#5', at: '2026-12-13T06:10:00.000Z' },
    { repo: 'a/repo', item: 'a/repo#5', at: '2026-12-13T06:40:00.000Z' },
  ];
  const repos = [{ repo: 'a/repo', lastCheck: '2026-12-13T06:30:00.000Z', firstConducted: '2026-12-13T05:00:00.000Z' }];
  // The issue's close arrived, a linked pull request merged later with no delivery: the later event is still missed.
  assert.deepEqual(missedEvents({ events, repos }, NOW), [{ repo: 'a/repo', item: 'a/repo#5' }]);
  // The other order decides the same, and the item is named once.
  assert.deepEqual(missedEvents({ events: [...events].reverse(), repos }, NOW), [{ repo: 'a/repo', item: 'a/repo#5' }]);
});

test('the unattended form changes nothing on GitHub or in the installation', async () => {
  const w = triggerWorld();
  let reinstalled = 0;
  installed(w, NO_TIMER, async () => {
    reinstalled += 1;
    return [];
  });
  withHook(w, 'https://other.test');
  const report = await check(w, false);
  assert.equal(reinstalled, 0);
  assert.equal(report.repaired, undefined);
  assert.deepEqual(report.notices, []);
  assert.deepEqual(w.gh.writes(), []);
  // Its own record moves: the repository's last check is kept.
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repoOf(w)}`) as { lastCheck?: string };
  assert.equal(entry.lastCheck, NOW.toISOString());
});

test('the check text names each finding and what a repair did', async () => {
  const w = triggerWorld();
  installed(w, GOOD);
  w.store.values.set(ORIGIN_KEY, { origin: ORIGIN });
  const report = await check(w);
  const lines = triggerText(report);
  assert.equal(lines[0], report.findings[0]?.text);
  assert.ok(lines.includes(report.findings[1]?.text ?? ''));
});
