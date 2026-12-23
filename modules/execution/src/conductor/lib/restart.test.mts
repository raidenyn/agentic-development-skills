import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  BRANCH,
  carePr,
  CHANGE_FOLDER,
  HEAD,
  ITEM_BRANCH,
  type RunWorld,
} from '../../../tests/support/conductor/fake-driver.mts';
import { issueKey } from '../../../tests/support/conductor/fake-github.mts';
import {
  addThread,
  dieAfter,
  drivePhase,
  notices,
  tickCtx,
  tickWorld,
} from '../../../tests/support/conductor/tick-ctx.mts';
import { conductBoard } from '../tick.mts';
import { restart } from './restart.mts';
import { stateKey } from './states.mts';
import type { BoardResult, RestartReport, StateEntry, TickCtx, TickInput } from './conductor.types.mts';

const OLD = '/t3/w/mcp:1';
const COMMENTS = issueKey('o/r', 7);
const STATE = stateKey('o/r', 7);

/** The task whose thread was archived, in `phase`. */
function gone(phase = 'plan'): RunWorld {
  const w = tickWorld();
  w.threads.get('mcp:1')!.archived = true;
  w.state.item.fields.runPhase = { name: phase };
  if (phase === 'care') w.state.prs = [carePr()];
  return w;
}

/** A planning item whose thread was archived and whose worktree holds the tasks folder. */
function goneItem(): RunWorld {
  const w = gone();
  w.state.item.fields.phase = { name: 'Planning' };
  w.state.item.issue.linkedBranches = [ITEM_BRANCH];
  w.state.heads[ITEM_BRANCH] = HEAD;
  w.threads.get('mcp:1')!.branch = ITEM_BRANCH;
  w.localBranches.clear();
  w.localBranches.set(ITEM_BRANCH, OLD);
  return w;
}

const handCtx = (w: RunWorld, attempt = 2): Promise<TickCtx> =>
  tickCtx(w, { trigger: 'hand', board: w.input.board, restart: { repo: 'O/R', issue: 7, attempt } });

async function run(w: RunWorld, attempt = 2, change: (ctx: TickCtx) => void = () => {}): Promise<RestartReport> {
  const ctx = await handCtx(w, attempt);
  change(ctx);
  await drivePhase(w, restart, ctx);
  assert.equal(ctx.reports!.length, 1);
  return ctx.reports![0]!;
}

const starts = (w: RunWorld): string[] => w.t3.calls.filter((call) => call.startsWith('thread start'));
const comments = (w: RunWorld): string[] => (w.state.issueComments[COMMENTS] ?? []).map((c) => c.body);
const newThread = (w: RunWorld) => [...w.threads.values()].find((thread) => thread.title === 'o/r#7 attempt 2');
const instruction = (w: RunWorld): string => newThread(w)!.messages[0]!.text;
const CHANGES_GIT = /worktree remove|branch -D|checkout --detach/;
const gitWrites = (w: RunWorld): string[] => w.git.calls.filter((call) => CHANGES_GIT.test(call));

/** The restart was refused for `why` and changed nothing. */
async function refused(w: RunWorld, why: RegExp, attempt = 2, change?: (ctx: TickCtx) => void): Promise<void> {
  const report = await run(w, attempt, change);
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason!, why);
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(gitWrites(w), []);
  assert.deepEqual(starts(w), []);
  assert.deepEqual(w.sent, []);
}

test('no other tick restarts an item', async () => {
  const w = gone();
  const { ctx } = await drivePhase(w, restart);
  assert.deepEqual(ctx.reports, []);
  assert.deepEqual(w.gh.writes(), []);
});

describe('continued', () => {
  test('Thread is only silent: it gets one message, Attempt stays and no thread is opened', async () => {
    const w = tickWorld();
    const ctx = await handCtx(w);
    await drivePhase(w, restart, ctx);
    assert.deepEqual(ctx.reports, [{ issue: 'o/r#7', attempt: 2, outcome: 'continued', thread: 'mcp:1' }]);
    assert.deepEqual(
      w.sent.map((s) => s.thread),
      ['mcp:1'],
    );
    assert.match(w.sent[0]!.text, /o\/r#7 attempt 1\b/);
    assert.deepEqual(w.state.item.fields.attempt, { number: 1 });
    assert.deepEqual(w.gh.writes(), []);
    assert.deepEqual(starts(w), []);
    assert.ok(ctx.settled.has(w.state.item.id), 'the thread table leaves the item alone in this tick');
  });

  test('Continue keeps what was tried: only the state and its actions are cleared', async () => {
    const w = tickWorld();
    const entry: StateEntry = { state: '1/x/quiet', since: 'x', done: { notice: 'x' }, tried: ['reviewer 9'] };
    w.store.values.set(STATE, { ...entry, since: '2026-12-13T04:00:00.000Z' });
    await run(w);
    const after = w.store.values.get(STATE) as StateEntry;
    assert.deepEqual([after.state, after.done, after.tried], ['', {}, ['reviewer 9']]);
  });

  test('the attempt the thread already has is accepted', async () => {
    const w = tickWorld();
    w.state.item.fields.attempt = { number: 2 };
    w.threads.get('mcp:1')!.title = 'o/r#7 attempt 2';
    assert.equal((await run(w)).outcome, 'continued');
  });

  const busy: [string, object, RegExp][] = [
    ['waits for an answer', { pendingRequestCount: 1, activeRunId: 't' }, /waits for the owner's answer/],
    ['runs', { activeRunId: 't', status: 'running' }, /runs/],
    ['has background work', { pendingBackgroundTasks: 1 }, /background work/],
  ];
  for (const [what, over, says] of busy) {
    test(`Thread ${what}: nothing is sent and the report says so`, async () => {
      const w = tickWorld();
      Object.assign(w.threads.get('mcp:1')!, over);
      const report = await run(w);
      assert.equal(report.outcome, 'continued');
      assert.match(report.reason!, says);
      assert.deepEqual(w.sent, []);
    });
  }

  test('a failed send is reported, not hidden', async () => {
    const w = tickWorld();
    const { t3 } = w.deps;
    w.deps.t3 = async (args, opts) =>
      args[1] === 'send' ? { code: 1, stdout: '', stderr: 'no', timedOut: false } : t3(args, opts);
    const report = await run(w);
    assert.equal(report.outcome, 'refused');
    assert.match(report.reason!, /thread send/);
  });
});

describe('refused before any write', () => {
  test("Run thread names another task's thread, for either attempt", async () => {
    for (const now of [1, 2]) {
      const w = tickWorld();
      w.state.item.fields.attempt = { number: now };
      w.threads.get('mcp:1')!.title = 'o/r#8 attempt 1';
      await refused(w, /mcp:1 is titled o\/r#8 attempt 1/);
    }
  });

  test('Thread cannot be read, a hidden one included', async () => {
    const w = tickWorld();
    const { t3 } = w.deps;
    w.deps.t3 = async (args, opts) =>
      args[1] === 'show' ? { code: 1, stdout: '', stderr: 'T3 is not running', timedOut: false } : t3(args, opts);
    await refused(w, /could not be read: .*T3 is not running/);
    w.state.item.fields.runThread = { text: 'workflow:1' };
    await refused(w, /could not be read/);
  });

  test('Skipped attempt: the report names Attempt and the command for the next one', async () => {
    await refused(gone(), /"Attempt" is 1.*cli\.mjs restart --board \S+ o\/r#7 attempt 2/, 3);
    await refused(tickWorld(), /"Attempt" is 1/, 3);
    await refused(gone(), /2 or more/, 1);
  });

  test('the gone thread of the attempt itself: the next attempt is the one to ask for', async () => {
    const w = gone();
    w.state.item.fields.attempt = { number: 2 };
    w.threads.get('mcp:1')!.title = 'o/r#7 attempt 2';
    await refused(w, /attempt 3/);
  });

  const ITEMS: [string, (w: RunWorld) => void, RegExp][] = [
    ['closed', (w) => (w.state.item.issue.state = 'CLOSED'), /closed/],
    ['archived', (w) => (w.state.item.isArchived = true), /archived/],
    ['untrusted', (w) => (w.state.item.issue.author = 'stranger'), /untrusted: stranger/],
    ['not in progress', (w) => (w.state.item.fields.status = { name: 'Backlog', updatedAt: 'x' }), /not In progress/],
    ['taken by the owner', (w) => (w.state.item.issue.assignees = ['o']), /not assigned to agent-bot/],
  ];
  for (const [what, arrange, why] of ITEMS) {
    test(`an item that is ${what}`, async () => {
      const w = gone();
      arrange(w);
      await refused(w, why);
    });
  }

  const PLACES: [string, (w: RunWorld) => void, RegExp][] = [
    ['no push permission', (w) => (w.state.repo.push = false), /no push permission/],
    ['no T3 project', (w) => w.store.values.delete('project-conductor/project/o/r'), /no verified T3 project/],
  ];
  for (const [what, arrange, why] of PLACES) {
    test(`a repository with ${what}`, async () => {
      const w = gone();
      arrange(w);
      await refused(w, why);
    });
  }

  test('an issue that is not on the board', async () => {
    const w = gone();
    w.state.boards[0]!.items = [];
    await refused(w, /not on the board/);
  });

  test('a gap of the board or of the repository, and no gap of another one', async () => {
    await refused(gone(), /model\.plan is missing/, 2, (ctx) => ctx.boardGaps.push('model.plan is missing'));
    await refused(gone(), /no workflow file/, 2, (ctx) => {
      ctx.gapped.push('o/r');
      ctx.repoGaps.push({ repo: 'o/r', gaps: ['no workflow file'] });
    });
    const w = gone();
    const other = await run(w, 2, (ctx) => ctx.gapped.push('o/other'));
    assert.equal(other.outcome, 'restarted');
  });

  test('another live thread of the attempt', async () => {
    const w = gone();
    addThread(w, { id: 'mcp:5' });
    await refused(w, /mcp:5/);
  });

  test('Old thread still works', async () => {
    for (const over of [{ activeRunId: 't' }, { pendingRequestCount: 1 }, { pendingBackgroundTasks: 1 }]) {
      const w = gone();
      Object.assign(w.threads.get('mcp:1')!, over);
      await refused(w, /mcp:1/);
    }
  });
});

describe('refused: branch and work', () => {
  test('Several linked branches: both are named, also with a live thread', async () => {
    for (const w of [gone(), tickWorld()]) {
      w.state.item.issue.linkedBranches = [BRANCH, 'feat/7-second'];
      await refused(w, /feat\/7-add-a-greet-function, feat\/7-second/);
    }
  });

  test('two heads of closing pull requests', async () => {
    const w = gone();
    w.state.item.issue.linkedBranches = [];
    w.state.prs = [carePr(), carePr({ number: 10, headRefName: 'feat/other' })];
    await refused(w, /several/);
  });

  test('a cut list of linked branches', async () => {
    const w = gone();
    const { gh } = w.deps;
    w.deps.gh = async (args, opts) => {
      const answer = await gh(args, opts);
      return { ...answer, stdout: answer.stdout.replace(/"linkedBranches":{"totalCount":1/g, '$&1') };
    };
    await refused(w, /too many linked branches/);
  });

  test('a branch of the same name that is not linked to the issue', async () => {
    const w = gone();
    w.state.item.issue.linkedBranches = [];
    await refused(w, /not linked/);
  });

  test('Unpushed commit: the worktree and the commit are named', async () => {
    const w = gone();
    w.unpushed.add(`origin/${BRANCH}`);
    await refused(w, new RegExp(`${OLD}.*${HEAD}`));
  });

  test('a branch with a commit nobody pushed and no worktree', async () => {
    const w = gone();
    w.localBranches.set(BRANCH, null);
    w.unpushed.add(`origin/${BRANCH}`);
    await refused(w, new RegExp(HEAD));
  });

  test('Task commit that reached only the default branch; the same is fine for an item run', async () => {
    const w = gone();
    w.unpushed.add(`origin/${BRANCH}`);
    await refused(w, new RegExp(OLD));
    assert.ok(!w.git.calls.some((call) => call.endsWith('origin/main')));
    const item = goneItem();
    item.unpushed.add(`origin/${ITEM_BRANCH}`);
    assert.equal((await run(item)).outcome, 'restarted');
    const neither = goneItem();
    neither.unpushed.add(`origin/${ITEM_BRANCH}`).add('origin/main');
    await refused(neither, new RegExp(OLD));
  });

  test('Dirty old worktree, of a task and of an item run', async () => {
    for (const w of [gone(), goneItem()]) {
      w.dirty.add(OLD);
      await refused(w, new RegExp(`${OLD}.*uncommitted`));
    }
  });

  test("the project's own checkout is never removed or detached", async () => {
    for (const w of [gone(), goneItem()]) {
      const [branch] = [...w.localBranches.keys()];
      w.localBranches.set(branch!, '/work/r/');
      await refused(w, /own checkout/);
    }
  });

  test('nor is the main checkout, when the project folder is another worktree, nor that folder', async () => {
    for (const [main, folder] of [
      ['/main', '/work/r'],
      [OLD, '/work/r'],
      ['/main', OLD],
    ] as const) {
      const w = goneItem();
      w.store.values.set('project-conductor/project/o/r', { folder });
      const { git } = w.deps;
      w.deps.git = async (args, opts) => {
        const answer = await git(args, opts);
        if (!args.includes('list')) return answer;
        return { ...answer, stdout: answer.stdout.replace('worktree /work/r\n', `worktree ${main}\n`) };
      };
      if (main === '/main' && folder === '/work/r') assert.equal((await run(w)).outcome, 'restarted');
      else await refused(w, /own checkout/);
    }
  });

  test('a task branch that is only here, since its remote one is gone', async () => {
    const w = gone();
    delete w.state.heads[BRANCH];
    await refused(w, new RegExp(HEAD));
  });
});

describe('refused: resume phase', () => {
  const PHASES: [string, string, (w: RunWorld) => void, RegExp][] = [
    ['implement with no branch', 'implement', (w) => (w.state.item.issue.linkedBranches = []), /no claimed branch/],
    ['implement with no remote head', 'implement', (w) => delete w.state.heads[BRANCH], /no remote head/],
    ['Pull request closed', 'implement', (w) => (w.state.prs = [carePr({ state: 'CLOSED' })]), /none is open/],
    ['care with no pull request', 'care', (w) => (w.state.prs = []), /no pull request/],
    ['another phase', 'plan', (w) => (w.state.item.fields.runPhase = { name: 'review' }), /Run phase.*review/],
  ];
  for (const [what, phase, arrange, why] of PHASES) {
    test(what, async () => {
      const w = gone(phase);
      arrange(w);
      await refused(w, why);
    });
  }

  test('Several change folders, or none', async () => {
    const w = gone('implement');
    const files = w.state.compare[BRANCH]!.files;
    files.push({ filename: 'openspec/changes/fix-judge/tasks.md', status: 'added' });
    await refused(w, /openspec\/changes\/greet\/.*openspec\/changes\/fix-judge\//);
    files.length = 0;
    await refused(w, /no change folder/);
  });

  test('a pull request of a fork from a branch of the same name is not the one in care', async () => {
    const w = gone('care');
    w.state.prs = [carePr({ headRepository: 'x/r', isCrossRepository: true, closes: false })];
    await refused(w, /no pull request/);
  });

  test('Item run in implement', async () => {
    const w = goneItem();
    w.state.item.fields.runPhase = { name: 'implement' };
    await refused(w, /an item run resumes only in plan, not implement/);
  });

  test('a model that cannot be resolved', async () => {
    const w = gone();
    w.state.readme = w.state.readme.replace(/model\.plan: \S+/, 'model.plan: claudeAgent/none#high');
    await refused(w, /model\.plan/);
  });
});

describe('restarted', () => {
  test('Thread archived: a new visible thread is attempt 2, on the plan model with the start instruction', async () => {
    const w = gone();
    const ctx = await handCtx(w);
    await drivePhase(w, restart, ctx);
    const thread = newThread(w)!;
    assert.deepEqual(ctx.reports, [{ issue: 'o/r#7', attempt: 2, outcome: 'restarted', thread: thread.id }]);
    assert.ok(ctx.settled.has(w.state.item.id));
    assert.equal(thread.branch, BRANCH);
    assert.equal(thread.model, 'claude-opus-5-5');
    assert.match(instruction(w), /openspec-ff-change[\s\S]*Launch key: o\/r#7 attempt 2[\s\S]*This is attempt 2/);
    const { attempt, runThread, runPhase, status } = w.state.item.fields;
    assert.deepEqual([attempt, runThread, runPhase], [{ number: 2 }, { text: thread.id }, { name: 'plan' }]);
    assert.equal(status?.name, 'In progress');
    assert.deepEqual(comments(w), ['Run restarted by the conductor.\nAttempt: 2\nPrevious thread: mcp:1\n']);
    assert.deepEqual(gitWrites(w), [`-C /work/r worktree remove ${OLD}`, `-C /work/r branch -D ${BRANCH}`]);
    assert.ok(w.git.calls.includes(`-C /work/r fetch origin ${BRANCH}`));
    assert.ok(!w.t3.calls.some((call) => call.startsWith('thread archive')));
    assert.ok(!w.gh.writes().some((call) => call.includes('label')));
  });

  test('Hidden thread of an earlier version, a missing thread, and work without a thread', async () => {
    const hidden = gone();
    addThread(hidden, { id: 'workflow:9' });
    hidden.threads.delete('mcp:1');
    hidden.state.item.fields.runThread = { text: 'workflow:9' };
    hidden.threads.get('workflow:9')!.title = 'hidden';
    assert.equal((await run(hidden)).outcome, 'restarted');
    const missing = gone();
    missing.threads.delete('mcp:1');
    assert.equal((await run(missing)).outcome, 'restarted');
    const none = gone();
    none.state.item.fields.runThread = null;
    none.threads.delete('mcp:1');
    assert.equal((await run(none)).outcome, 'restarted');
    assert.match(comments(none)[0]!, /Previous thread: none/);
  });

  test('Restart in implement and care: the apply instruction at the remote head, and the phase stays', async () => {
    for (const phase of ['implement', 'care']) {
      const w = gone(phase);
      assert.equal((await run(w)).outcome, 'restarted');
      const text = instruction(w);
      assert.match(text, /^\/openspec-apply-change greet within \/task-run/);
      for (const line of ['Launch key: o/r#7 attempt 2', `Head: ${HEAD}`, `Change folder: ${CHANGE_FOLDER}`]) {
        assert.ok(text.includes(line), line);
      }
      assert.deepEqual(w.state.item.fields.runPhase, { name: phase });
    }
  });

  test('Open pull request, no linked branch: its head is the branch and none is created', async () => {
    const w = gone('implement');
    w.state.item.issue.linkedBranches = [];
    w.state.prs = [carePr()];
    assert.equal((await run(w)).outcome, 'restarted');
    assert.equal(newThread(w)!.branch, BRANCH);
    assert.ok(!w.gh.writes().some((call) => call.includes('createLinkedBranch')));
  });

  test('in plan a missing branch is created and linked before the thread, also with an empty Run phase', async () => {
    const w = gone();
    w.state.item.fields.runPhase = null;
    w.state.item.issue.linkedBranches = [];
    delete w.state.heads[BRANCH];
    w.state.heads.main = HEAD;
    w.localBranches.clear();
    assert.equal((await run(w)).outcome, 'restarted');
    assert.deepEqual(w.state.item.issue.linkedBranches, [BRANCH]);
    assert.equal(newThread(w)!.branch, BRANCH);
    assert.match(instruction(w), /openspec-ff-change/);
  });
});

test('a dead task without a key is restarted', async () => {
  const w = gone();
  w.state.item.issue.body = 'Written by hand.';
  assert.equal((await run(w)).outcome, 'restarted');
});

describe('restarted: an item run', () => {
  const unnamed = (w: RunWorld): void => {
    w.state.readme = w.state.readme.replace('skill.Planning: my-planning\n', '');
  };
  test('Dead item run without a skill line: nothing is written, and the report names the line', async () => {
    const w = goneItem();
    unnamed(w);
    w.state.item.issue.body = '<!-- task: o/rfc/7 -->\n<!-- run: other -->\nText.';
    await refused(w, /`skill\.Planning: <skill>`/);
  });
  test('the skill of the settings runs the item, whatever a line of its body says', async () => {
    const w = goneItem();
    w.state.item.issue.body = '<!-- task: o/rfc/7 -->\n<!-- run: other -->\nText.';
    assert.equal((await run(w)).outcome, 'restarted');
    assert.match(instruction(w), /^.my-planning within .task-run/);
  });
  test('a plan item that runs without Phase Close is restarted with the close skill', async () => {
    const w = goneItem();
    w.state.item.fields.phase = null;
    w.state.item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
    assert.equal((await run(w)).outcome, 'restarted');
    assert.match(instruction(w), /^.my-close within .task-run/);
  });
  test('an item run that continues a live thread needs no skill line', async () => {
    const w = goneItem();
    unnamed(w);
    w.threads.get('mcp:1')!.archived = false;
    assert.equal((await run(w)).outcome, 'continued');
  });
  test('Item run with a tasks folder: the worktree stays, detached, and the instruction names it', async () => {
    const w = goneItem();
    assert.equal((await run(w)).outcome, 'restarted');
    assert.deepEqual(gitWrites(w), [`-C ${OLD} checkout --detach`, `-C /work/r branch -D ${ITEM_BRANCH}`]);
    assert.match(instruction(w), /earlier worktree \/t3\/w\/mcp:1 /);
    assert.ok((w.store.values.get(STATE) as StateEntry).tried.includes(`worktree ${OLD}`));
  });

  test('an item run whose branch is gone everywhere: the newest worktree an attempt left is named', async () => {
    const w = goneItem();
    w.localBranches.clear();
    w.store.values.set(STATE, { state: '', since: '', done: {}, tried: ['worktree /a', 'worktree /b', 'x'] });
    assert.equal((await run(w)).outcome, 'restarted');
    assert.match(instruction(w), /earlier worktree \/b /);
  });

  test('an item run whose remote branch is gone gets a new one', async () => {
    const w = goneItem();
    w.state.item.issue.linkedBranches = [];
    delete w.state.heads[ITEM_BRANCH];
    w.state.heads.main = HEAD;
    assert.equal((await run(w)).outcome, 'restarted');
    assert.deepEqual(w.state.item.issue.linkedBranches, [ITEM_BRANCH]);
  });
});

describe('Restart step', () => {
  const boardPart = async (w: RunWorld, input: TickInput): Promise<BoardResult> => {
    const { board } = await tickCtx(w);
    return (await drivePhase(w, () => conductBoard(board.ref, input, 'tick-9', w.deps))).value;
  };

  test('Thread is gone: the hand tick restarts it before the thread table, with a full board, and reports it', async () => {
    const w = gone();
    w.state.readme = w.state.readme.replace('model.plan:', 'maxParallel: 1\nmodel.plan:');
    const input = { trigger: 'hand', board: w.input.board, restart: { repo: 'o/r', issue: 7, attempt: 2 } } as const;
    const result = await boardPart(w, input);
    const id = newThread(w)!.id;
    assert.deepEqual(result.restart, { issue: 'o/r#7', attempt: 2, outcome: 'restarted', thread: id });
    assert.ok(result.notes.includes(`restart o/r#7 attempt 2: restarted (thread ${id})`));
    assert.deepEqual(result.phases, [
      'preflight',
      'read',
      'repair',
      'settle',
      'read-again',
      'identity-again',
      'projects',
      'end-of-board',
      'restart',
      'threads',
      'start',
      'listed',
      'sweep',
      'pass',
    ]);
    assert.deepEqual(notices(w), []);
  });

  test('an ended board restarts nothing', async () => {
    const w = gone();
    w.state.item.fields.status = { name: 'Done', updatedAt: 'x' };
    w.state.item.issue.assignees = [];
    w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
    w.state.milestones['o/r'] = [{ number: 1, title: 'M1', state: 'closed' }];
    const input = { trigger: 'hand', board: w.input.board, restart: { repo: 'o/r', issue: 7, attempt: 2 } } as const;
    const result = await boardPart(w, input);
    assert.deepEqual(result.phases.slice(-4), ['end-of-board', 'listed', 'sweep', 'pass']);
    assert.equal(result.restart, undefined);
  });

  test('Timer tick finds a dead thread: it sends the notice and opens nothing', async () => {
    const w = gone();
    const result = await boardPart(w, { trigger: 'timer' });
    assert.ok(!result.phases.includes('restart'));
    assert.equal(notices(w).length, 1);
    assert.deepEqual(starts(w), []);
  });

  test('two restarts of one item: the second goes on in the thread the first opened', async () => {
    const w = gone();
    assert.equal((await run(w)).outcome, 'restarted');
    assert.match((await run(w)).reason!, /still runs a turn/);
    assert.equal(starts(w).length, 1);
    assert.equal(comments(w).length, 1);
  });
});

describe('a restart that broke off', () => {
  test("a stranger's comment is not the restart comment", async () => {
    const w = gone();
    const body = 'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: x\n';
    w.state.issueComments[COMMENTS] = [{ id: 1, author: 'x', body, createdAt: '2026-12-13T05:00:00Z' }];
    await run(w);
    assert.equal(comments(w).length, 2);
  });

  const STEPS = ['free', 'attempt', 'comment', 'thread', 'record'];
  const WORLDS: [string, () => RunWorld][] = [
    ['a task', () => gone()],
    [
      'a task with an empty branch',
      () => {
        const w = gone();
        w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
        return w;
      },
    ],
    ['an item run', goneItem],
  ];
  for (const [what, world] of WORLDS) {
    for (const between of [false, true]) {
      for (const step of STEPS) {
        test(`${what} after "${step}"${between ? ', with a timer tick between' : ''}`, async () => {
          const w = world();
          const ctx = await handCtx(w);
          const first = await drivePhase(w, (c) => dieAfter(restart(c), `restart ${step} `), ctx);
          assert.ok(first.names.at(-1)!.startsWith(`restart ${step} `));
          if (between) {
            await drivePhase(w, (c) => conductBoard(c.board.ref, { trigger: 'timer' }, 'tick-2', w.deps));
            assert.equal(w.state.item.fields.status?.name, 'In progress');
            assert.deepEqual(w.state.item.issue.assignees, ['agent-bot']);
          }
          const report = await run(w);
          assert.notEqual(report.outcome, 'refused', report.reason);
          assert.equal(starts(w).length, 1);
          assert.equal(comments(w).length, 1);
          assert.deepEqual(w.state.item.fields.attempt, { number: 2 });
          assert.deepEqual(w.state.item.fields.runThread, { text: newThread(w)!.id });
          if (what === 'an item run') assert.match(instruction(w), /earlier worktree \/t3\/w\/mcp:1 /);
          assert.ok(!notices(w).some((text) => text.includes('left')));
        });
      }
    }
  }

  test('a step that fails ends the restart, says where, and the same command goes on', async () => {
    const w = gone();
    const { t3 } = w.deps;
    w.deps.t3 = async (args, opts) =>
      args[1] === 'start' ? { code: 1, stdout: '', stderr: 'no room', timedOut: false } : t3(args, opts);
    const report = await run(w);
    assert.equal(report.outcome, 'refused');
    assert.match(report.reason!, /thread.*no room.*same command/);
    assert.deepEqual(w.state.item.fields.runThread, { text: 'mcp:1' });
    w.deps.t3 = t3;
    assert.equal((await run(w)).outcome, 'restarted');
    assert.equal(comments(w).length, 1);
  });

  const CHANGES: [string, (w: RunWorld) => void, RegExp][] = [
    ['takes', (w) => (w.state.item.issue.assignees = ['o']), /not assigned/],
    ['gives another thread', (w) => (w.state.item.fields.runThread = { text: 'mcp:8' }), /"Run thread" changed/],
    ['gives another attempt', (w) => (w.state.item.fields.attempt = { number: 5 }), /"Attempt" is 5, not 2/],
  ];
  for (const [what, change, why] of CHANGES) {
    test(`an item the owner ${what} in the middle gets no further write`, async () => {
      const w = gone();
      const { gh } = w.deps;
      w.deps.gh = async (args, opts) => {
        const answer = await gh(args, opts);
        if (args.join(' ').startsWith('issue comment')) change(w);
        return answer;
      };
      assert.match((await run(w)).reason!, why);
      assert.deepEqual(starts(w), []);
    });
  }

  test('a thread the owner replaces while it is judged gets no message', async () => {
    const w = tickWorld();
    const ctx = await handCtx(w);
    const { t3 } = w.deps;
    w.deps.t3 = async (args, opts) => {
      const answer = await t3(args, opts);
      if (args[1] === 'show') w.state.item.fields.runThread = { text: 'mcp:8' };
      return answer;
    };
    await drivePhase(w, restart, ctx);
    assert.match(ctx.reports![0]!.reason!, /"Run thread" changed/);
    assert.deepEqual(w.sent, []);
  });
});
