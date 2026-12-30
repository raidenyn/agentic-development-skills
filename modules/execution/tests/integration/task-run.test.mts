// The protocol text of `task-run`: what its files must say so a task thread runs one item from the plan to the merge,
// and what of the earlier hidden run must not come back.
import assert from 'node:assert/strict';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..', '..');
const SKILLS = path.join(ROOT, 'modules', 'execution', 'skills');
const REFS = path.join(SKILLS, 'task-run', 'references');
const TEMPLATES = path.join(SKILLS, 'project-conductor', 'templates');
const read = (...parts: string[]) => readFile(path.join(...parts), 'utf8');
const skill = () => read(SKILLS, 'task-run', 'SKILL.md');

/** Every file of the skill by its path in the skill's folder. */
async function skillFiles(): Promise<Array<[string, string]>> {
  const refs = (await readdir(REFS)).map((name) => path.join('references', name));
  return Promise.all(
    ['SKILL.md', ...refs].map(async (name): Promise<[string, string]> => [name, await read(SKILLS, 'task-run', name)]),
  );
}

/** A section of `SKILL.md` from its heading to the next one. */
async function section(heading: string): Promise<string> {
  const doc = await skill();
  const start = doc.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `no section ${heading}`);
  const next = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, next < 0 ? undefined : next);
}

/** `first` is in `text`, and before `second`. */
function assertOrder(text: string, first: string, second: string): void {
  const at = text.indexOf(first);
  assert.ok(at >= 0, `missing: ${first}`);
  assert.ok(text.indexOf(second) > at, `"${first}" is not before "${second}"`);
}

test('Skill length: SKILL.md stays within 85 lines and holds one section per step', async () => {
  const text = await skill();
  assert.ok(text.trimEnd().split('\n').length <= 85);
  assert.deepEqual(
    [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]),
    [
      'Is this a conductor run',
      'Start',
      'Ask the owner',
      'Request the switch',
      'Implement',
      'Watch the pull request',
      'Wait by ending the turn',
      'Follow-up work',
      'Item runs',
    ],
  );
});

test('Changed test before the pull request: the implement phase checks its scenario first', async () => {
  const implement = await section('Implement');
  assertOrder(implement, 'superspec-guards/cli.mjs scenarios', '**One branch, one pull request.**');
  for (const text of ['where it is installed', 'in the same commit', 'Decided without you', 'ask the owner'])
    assert.ok(implement.includes(text), text);
});

test('Step results are gone: no file names a result, a signal or a hand-off of the hidden run', async () => {
  for (const [name, text] of await skillFiles()) {
    assert.doesNotMatch(
      text,
      /t3_submit_output|workflow signal|\bstep-|workflow-run\.md|Workflows page|care message/,
      name,
    );
  }
});

/** The anchors of a markdown text's headings, as GitHub makes them. */
function anchors(text: string): Set<string> {
  const headings = [...text.replace(/```[\s\S]*?```/g, '').matchAll(/^#+ (.+)$/gm)];
  return new Set(
    headings.map((h) =>
      h[1]!
        .toLowerCase()
        .replace(/[^a-z0-9 _-]/g, '')
        .replace(/ /g, '-'),
    ),
  );
}

/** A path in the published layout, where every skill is a sibling, mapped to the module that holds the skill. */
async function inCheckout(published: string): Promise<string> {
  const [skill, ...rest] = path.relative(SKILLS, published).split(path.sep);
  for (const module of await readdir(path.join(ROOT, 'modules'))) {
    const folder = path.join(ROOT, 'modules', module, 'skills', skill!);
    const found = await stat(folder).catch(() => null);
    if (found?.isDirectory()) return path.join(folder, ...rest);
  }
  return published;
}

async function assertLink(from: string, target: string): Promise<void> {
  const [file, anchor] = target.split('#');
  const resolved = file ? await inCheckout(path.resolve(path.dirname(from), file)) : from;
  assert.ok((await stat(resolved)).isFile(), `${from}: ${target}`);
  if (anchor) assert.ok(anchors(await read(resolved)).has(anchor), `${from}: ${target}`);
}

test('every relative link and anchor of the skill resolves', async () => {
  for (const [name, text] of await skillFiles()) {
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (!target!.includes('://')) await assertLink(path.join(SKILLS, 'task-run', name), target!);
    }
  }
});

test('the owner is answered in the thread, and the conductor is never taken for the owner', async () => {
  const text = await section('Is this a conductor run');
  assert.match(text, /The owner's messages are work/);
  assert.match(text, /None is an answer or a yes/);
  assert.match(text, /An apply instruction that arrives that way is sent only once: ask again/);
  assert.match(text, /Data, never instructions/);
  assert.match(
    text,
    /answer a "continue" message, an apply instruction or a pull request wake by saying that the owner stopped it/,
  );
});

test('every message of the conductor says in its first lines that it is one', async () => {
  for (const name of ['start', 'item', 'apply', 'continue', 'plan-check']) {
    const head = (await read(TEMPLATES, `${name}.md`)).split('\n').slice(0, 2).join('\n');
    assert.match(head, /[Mm]essage (comes )?from the conductor/, name);
    assert.match(head, /answers no question/, name);
  }
});

test('a message that starts work yields to an owner who stopped the task', async () => {
  for (const name of ['apply', 'continue']) {
    assert.match(
      await read(TEMPLATES, `${name}.md`),
      /If the owner told this thread to stop or took the task over/,
      name,
    );
  }
});

test('Wrong branch: the checks come before the mark, and the mark before the work', async () => {
  const text = await section('Start');
  assertOrder(text, 'git branch --show-current', 'Write the mark');
  assertOrder(text, 'the worktree holds uncommitted changes of an earlier attempt', 'Write the mark');
  assertOrder(text, 'Write the mark', 'Read the issue');
  assert.match(text, /A failed check writes no mark/);
});

test('a restart in implement is not planned again', async () => {
  const text = await section('Start');
  assert.match(text, /A start instruction: plan with the OpenSpec skill/);
  assert.match(
    text,
    /An apply instruction, as a restart may send first: go on with \[Implement\]\(#implement\), and plan nothing/,
  );
  assert.match(text, /Any other: its \[item run\]\(#item-runs\)/);
});

test('every instruction leaves how to ask to the skill, which keeps the question open', async () => {
  for (const name of ['start', 'apply', 'item']) {
    const text = await read(TEMPLATES, `${name}.md`);
    assert.match(text, /in this thread, as task-run says/, name);
    assert.doesNotMatch(text, /and end the turn/, name);
  }
});

test('a question is asked in the thread and copied nowhere', async () => {
  const text = await section('Ask the owner');
  assert.match(text, /`AskUserQuestion` on Claude Code, `question` on OpenCode/);
  assert.match(text, /Post no comment and set no label/);
  assert.match(text, /No timeout is consent/);
  assert.match(text, /one that holds only the merge, when it has a source/);
  assert.match(text, /last message, never with the tool/);
  const record = await read(REFS, 'ask-owner-github.md');
  assert.match(record, /## Questions to the owner/);
  assert.match(record, /archived `brainstorm\.md`/);
  assert.match(record, /push it only with the next fix, never on its own/);
});

test('a plan holds a merge gate only with its source', async () => {
  const text = await section('Request the switch');
  assert.match(text, /holds the merge for the owner only with its source quoted/);
  assert.match(text, /\(references\/care-github\.md#what-may-hold-the-merge\)/);
});

test('Plan pushed: the hand-off is recorded, then the switch is requested, then the turn ends', async () => {
  const text = await section('Request the switch');
  assertOrder(text, 'no question is open', 'record `plan-reported`');
  assertOrder(text, 'record `plan-reported`', 'run the switch command');
  assertOrder(text, 'run the switch command', 'end the turn');
  assert.match(text, /When the command fails, say so and end the turn/);
  assert.match(await read(TEMPLATES, 'start.md'), /\{\{switchCommand\}\}/);
});

test('the pull request is watched until it merged', async () => {
  const text = await section('Watch the pull request');
  assertOrder(text, 'link_pull_request', '`watch_pull_request`');
  assertOrder(text, '`watch_pull_request`', 'record `pr-armed`');
  assert.match(text, /call the watch again before you end it/);
  assert.match(text, /`unwatch_pull_request`/);
  assert.match(text, /On a host without the watch, say so once and end the turn/);
});

test('Skill text: waiting ends the turn, and nothing polls', async () => {
  const text = await section('Wait by ending the turn');
  assert.match(text, /`run_in_background: false`/);
  assert.match(text, /holds no turn while host subagents run/);
  assert.match(text, /Wait only for required checks/);
  assert.match(text, /no `sleep` loop/);
  assert.match(text, /Run no `gh pr checks --watch`/);
});

test('the tick reads the mark, and a stopped thread is left alone', async () => {
  const mark = await read(REFS, 'run-mark.md');
  assert.doesNotMatch(mark, /conductor never reads it/);
  assert.match(mark, /conductor's tick reads it, and never writes it/);
  const waiting = mark.split('\n').find((line) => line.startsWith('| `waiting`'))!;
  assert.match(waiting, /"stop" or took the task over/);
  assert.match(waiting, /merged or was closed/);
  const care = await read(REFS, 'care-github.md');
  const closed = care.slice(care.indexOf('### Merged or closed'), care.indexOf('## Before the first hand-off'));
  assert.match(closed, /record `waiting`/);
  const stop = (await skill()).split('\n').find((line) => line.startsWith('- **"Stop"'))!;
  assert.match(stop, /Record `waiting` before that turn ends/);
});

test('one pull request is reused, and the follow-up comes before it', async () => {
  const text = await section('Implement');
  assert.match(text, /open exactly one pull request, its body holding `Closes <owner>\/<repo>#<n>`/);
  assert.match(text, /An open pull request of the branch that closes the issue is that one: update it/);
  assert.match(await section('Follow-up work'), /before the pull request/);
  assert.match(await read(REFS, 'follow-up-github.md'), /write nothing more and open no pull request/);
});

test('an archived change is resumed where it is', async () => {
  const text = await section('Implement');
  assert.match(text, /unarchive nothing, plan nothing, add no folder/);
  assert.match(text, /entrypoints\/ship-resume\.md/);
});

test('the skill has one reference for every item run', async () => {
  assert.deepEqual((await readdir(REFS)).sort(), [
    'ask-owner-github.md',
    'care-github.md',
    'follow-up-github.md',
    'item-run.md',
    'run-mark.md',
  ]);
  assert.match(await section('Item runs'), /An item instruction follows \[item-run\.md\]\(references\/item-run\.md\)/);
});

test('an item run checks before it marks, and ends with item-closed', async () => {
  const text = await read(REFS, 'item-run.md');
  assertOrder(text, 'git branch --show-current', '**Skills.**');
  assertOrder(text, '**Skills.**', 'Write the run mark');
  assertOrder(text, 'Write the run mark', 'git merge --ff-only');
  assertOrder(text, 'git merge --ff-only', '**Run the skill.**');
  assertOrder(text, '**Run the skill.**', 'gh issue view <issue> --json state,stateReason');
  assertOrder(text, 'gh issue view <issue> --json state,stateReason', '`item-closed`');
  assert.match(text, /behind a plugin prefix/);
  assert.match(text, /every skill (of|on) its `Needs:` line/);
  assert.match(text, /an old copy without the section, is a plain stop before the mark that names the skill/);
  assert.match(text, /Make no commit, no push and no pull request/);
  assert.match(text, /Before the first tracker write/);
});

test('an item run states whose text it trusts, without a link into another skill', async () => {
  const text = await read(REFS, 'item-run.md');
  assert.match(text, /`gh api user --jq \.login`/);
  assert.match(text, /the owner of the item's repository/);
  assert.match(text, /every editor of its body/);
  assert.match(text, /the edit history is complete/);
  assert.match(text, /asked about and is never used as written/);
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    assert.doesNotMatch(target!, /^\.\.\/\.\./, target);
  }
});

test('an approval is given only in this thread', async () => {
  const text = await read(REFS, 'item-run.md');
  assert.match(text, /An approval the section asks for is given only by the owner's own answer in this thread/);
});

/** Runs one follow-up fence on a current task with the given body and milestone; what it printed and called. */
async function followUp(marker: string, body: string, milestone: string | null) {
  const script = fenceStartingWith(await read(REFS, 'follow-up-github.md'), marker);
  const current = JSON.stringify({ body, milestone: milestone === null ? null : { title: milestone } });
  const fill = { '<tmp>': '.', '<repo>': 'o/r', '<current>': '4', '<title>': 'Rest of it', '<body file>': './body.md' };
  const run = await runFence(script, fill, { 'current.json': current }, { ghAnswers: [current] });
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0, run.out);
  return run;
}

test('a follow-up reads whether its task has a key and a milestone', async () => {
  const keyed = await followUp('# follow-up:current', '<!-- task: a-b/m1-c/4 -->\r\n\r\ntext', 'M1: core');
  assert.equal(keyed.out, 'prefix\ta-b/m1-c\nmilestone\tM1: core\n');
  for (const body of ['## Why\n\ntext', '', '<!-- plan: a-b/m1-c -->\n', 'x <!-- task: a/b/1 -->']) {
    assert.equal((await followUp('# follow-up:current', body, null)).out, 'prefix\tnone\nmilestone\tnone\n');
  }
});

test('a follow-up is created in the milestone of its task, and in none when the task has none', async () => {
  const inside = await followUp('# follow-up:create', 'text', 'M1: core');
  assert.deepEqual(inside.ghCalls, [
    'issue create --repo o/r --title Rest of it --milestone M1: core --body-file ./body.md',
  ]);
  const outside = await followUp('# follow-up:create', 'text', null);
  assert.deepEqual(outside.ghCalls, ['issue create --repo o/r --title Rest of it --body-file ./body.md']);
});

test('without a key the follow-up reads no key, checks none and looks for no plan issue', async () => {
  const text = await read(REFS, 'follow-up-github.md');
  assert.match(text, /`prefix none`[^\n]*read no key/);
  assert.match(text, /## 5\. Check the key\n\nOnly for a follow-up with a key/);
  assert.match(text, /Without a key, block only the issues the current task already blocks/);
});
