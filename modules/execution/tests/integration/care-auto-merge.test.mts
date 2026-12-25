import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, type GhAnswer, runFence } from '../../../../tests/support/doc-fence.mts';

const SKILL = path.join(
  fileURLToPath(new URL('../../../..', import.meta.url)),
  'modules',
  'execution',
  'skills',
  'task-run',
  'SKILL.md',
);
const CARE = path.join(path.dirname(SKILL), 'references', 'care-github.md');
const CHECK = 'auto-merge check';

const fence = async () => fenceStartingWith(await readFile(CARE, 'utf8'), 'gh pr merge <n> --disable-auto');

/** Turn auto-merge off with the documented fence; `answers` are what `gh` prints, call by call. */
async function turnOff(answers: Array<string | GhAnswer>) {
  const run = await runFence(await fence(), { '<n>': '5' }, {}, { errexit: false, ghAnswers: answers });
  await rm(run.dir, { recursive: true, force: true });
  return run;
}

/** The text from `from` up to `to`, both of which must be there. */
function between(doc: string, from: string, to: string): string {
  const start = doc.indexOf(from);
  const end = doc.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `section not found: ${from}`);
  return doc.slice(start, end);
}

/** `first` is in `text`, and before `second`. */
function assertOrder(text: string, first: string, second: string): void {
  const at = text.indexOf(first);
  assert.ok(at >= 0, `missing: ${first}`);
  assert.ok(text.indexOf(second) > at, `"${first}" is not before "${second}"`);
}

test('the fence turns auto-merge off and then reads the pull request back', async () => {
  const run = await turnOff(['', 'OPEN off\n']);
  assert.equal(run.ghCalls.length, 2);
  assert.equal(run.ghCalls[0], 'pr merge 5 --disable-auto');
  assert.match(run.ghCalls[1], /^pr view 5 --json state,autoMergeRequest /);
  assert.equal(run.out, 'OPEN off\n');
});

test('the read-back decides when the turn-off command fails', async () => {
  const run = await turnOff([{ code: 1, err: 'already off' }, 'OPEN off\n']);
  assert.equal(run.code, 0);
  assert.equal(run.out, 'OPEN off\n');
});

test('a failed read-back prints no state', async () => {
  const run = await turnOff(['', { code: 1, err: 'no network' }]);
  assert.equal(run.out, '');
});

const STATES = [
  { pr: { state: 'OPEN', autoMergeRequest: null }, printed: 'OPEN off' },
  { pr: { state: 'OPEN', autoMergeRequest: { mergeMethod: 'SQUASH' } }, printed: 'OPEN on' },
  { pr: { state: 'MERGED', autoMergeRequest: null }, printed: 'MERGED off' },
];

for (const { pr, printed } of STATES) {
  test(`the read-back prints ${printed}`, async () => {
    const filter = /--jq '([^']+)'/.exec(await fence())?.[1] ?? '';
    const out = execFileSync('jq', ['-r', filter], { input: JSON.stringify(pr), encoding: 'utf8' });
    assert.equal(out, `${printed}\n`);
  });
}

test('a care turn makes the auto-merge check before the stop guard', async () => {
  const turn = between(await readFile(CARE, 'utf8'), '## A care turn', '## Fix attempts');
  assertOrder(turn, CHECK, '**Head review guard.**');
  assert.doesNotMatch(turn, /never disarmed|auto-merge stays as it is/);
});

const beforeHandOff = async () =>
  between(await readFile(CARE, 'utf8'), '## Before the first hand-off', '## A care turn');

test('the first hand-off makes the auto-merge check before the stop guard', async () => {
  assert.match(await readFile(SKILL, 'utf8'), /\(references\/care-github\.md#before-the-first-hand-off\)/);
  const rule = await beforeHandOff();
  assertOrder(rule, CHECK, 'Head review stopped');
  assertOrder(rule, CHECK, 'items 1 to 4');
  assertOrder(rule, 'items 1 to 4', 'record `pr-armed`');
});

test('the hand-off waits for auto-merge and for nothing that can be fixed', async () => {
  const rule = await beforeHandOff();
  assert.match(rule, /arming merged it at once/);
  assert.match(rule, /nothing is left to fix and a required check is unfinished[^\n]*record `waiting`/);
});

const mergeGate = async () =>
  (await readFile(CARE, 'utf8')).split('\n### What may hold the merge\n')[1]!.split('\n#')[0]!;

test('a merge gate needs a source outside the plan', async () => {
  const rule = await mergeGate();
  assert.match(rule, /the task's text, the owner's own message, the base branch or a written rule of the repository/);
  assert.match(rule, /planning files and another task's precedent do not count/);
  assert.match(rule, /\*\*No source:\*\*[^\n]*arm auto-merge/);
  assert.match(rule, /\*\*Only the base branch:\*\*[^\n]*ask nothing/);
  assert.match(rule, /\*\*Any other source, also beside the base branch:\*\*[^\n]*keep auto-merge off/);
});

test('a merge gate with a source is asked so that an approval on GitHub wakes the thread', async () => {
  const rule = await mergeGate();
  assertOrder(rule, 'watch the pull request', 'record `waiting`');
  assert.match(rule, /last message, not with the question tool/);
  assert.match(rule, /approving review[^\n]*counts as the yes/);
  assert.match(rule, /A yes holds for later heads/);
});

test('the merge gate is checked before auto-merge is armed, and a wait for the owner is not pr-armed', async () => {
  const turn = between(await readFile(CARE, 'utf8'), '## A care turn', '### A covered head');
  assert.match(turn, /\n4\. [^\n]*Before you arm auto-merge or leave it on[^\n]*\(#what-may-hold-the-merge\)/);
  assert.match(await beforeHandOff(), /waits for the owner's answer[^\n]*`waiting`, never `pr-armed`/);
});

test('No reviewer requested: the thread leaves the request to the tick', async () => {
  assert.match(await readFile(CARE, 'utf8'), /Request no reviewer: the conductor's tick does it once/);
});

test('Merged: the watch ends and nothing more is written', async () => {
  const text = between(await readFile(CARE, 'utf8'), '### Merged or closed', '## Before the first hand-off');
  assert.match(text, /write nothing more on GitHub, end the watch/);
});

test('a care turn’s stop guard comes before every other care write, and a cleared stop resumes first', async () => {
  const turn = between(await readFile(CARE, 'utf8'), '## A care turn', '## Fix attempts');
  assert.match(turn, /without `, cleared` stops for the owner \(Ask\) before any other care write/);
  assert.match(turn, /a cleared one resumes by the head review's own clear rules first/);
});

test('every head review push writes its line, and a merged remote change is reviewed before it is named', async () => {
  const turn = between(await readFile(CARE, 'utf8'), '## A care turn', '## Fix attempts');
  assert.match(
    turn,
    /cleared stop's resume that pushes a new head writes the `Head review:` line right after that push/,
  );
  assert.match(turn, /When the Push rule had to pull and merge a remote change first, no line is written/);
  assertOrder(turn, 'When the Push rule had to pull', 'item 3 reviews it now');
});

// ---- a branch behind its base ----

const HEAD = 'a'.repeat(40);
const behindSection = async () =>
  between(await readFile(CARE, 'utf8'), '### A branch behind its base', '## Fix attempts');

/** Compare the judged head with the base by the documented fence. */
async function compare(answers: Array<string | GhAnswer>) {
  const doc = await behindSection();
  const values = { '<n>': '5', '<repo>': 'o/r', '<sha>': HEAD };
  const run = await runFence(
    fenceStartingWith(doc, "judged='<sha>'"),
    values,
    {},
    { errexit: false, ghAnswers: answers },
  );
  await rm(run.dir, { recursive: true, force: true });
  return run;
}

test('the fence compares the judged head with the base', async () => {
  const run = await compare([`${HEAD} main APPROVED\n`, '2\n']);
  assert.equal(run.out, 'behind 2\n');
  assert.equal(run.ghCalls.length, 2);
  assert.match(run.ghCalls[0], /^pr view 5 --repo o\/r --json headRefOid,baseRefName,reviewDecision /);
  assert.equal(run.ghCalls[1], `api repos/o/r/compare/${HEAD}...main --jq .ahead_by`);
});

test('the name of the base branch reaches GitHub as it is, and the shell runs nothing in it', async () => {
  const base = 'release-$(id)`id`';
  const run = await compare([`${HEAD} ${base} APPROVED\n`, '1\n']);
  assert.equal(run.out, 'behind 1\n');
  assert.equal(run.ghCalls[1], `api repos/o/r/compare/${HEAD}...${base} --jq .ahead_by`);
});

test('the fence prints current when the base has nothing new, with no review required', async () => {
  assert.equal((await compare([`${HEAD} main \n`, '0\n'])).out, 'current\n');
});

test('another head than the judged one is moved, and is not compared', async () => {
  const run = await compare([`${'b'.repeat(40)} main APPROVED\n`]);
  assert.equal(run.out, 'moved\n');
  assert.equal(run.ghCalls.length, 1);
});

for (const decision of ['REVIEW_REQUIRED', 'CHANGES_REQUESTED']) {
  test(`${decision} on a branch behind is a missing review`, async () => {
    assert.equal((await compare([`${HEAD} main ${decision}\n`, '2\n'])).out, 'review missing\n');
  });
}

const FAILED: [string, Array<string | GhAnswer>][] = [
  ['the pull request cannot be read', [{ code: 1, err: 'no network' }]],
  ['the pull request read prints nothing', ['']],
  ['the comparison cannot be read', [`${HEAD} main APPROVED\n`, { code: 1, err: 'no network' }]],
  ['the comparison gives no number', [`${HEAD} main APPROVED\n`, 'null\n']],
];
for (const [what, answers] of FAILED) {
  test(`the fence fails and prints nothing when ${what}`, async () => {
    const run = await compare(answers);
    assert.notEqual(run.code, 0);
    assert.equal(run.out, '');
  });
}

test('the pull request read prints the head and an empty decision', async () => {
  const filter = /--jq '([^']+)'/.exec(fenceStartingWith(await behindSection(), "judged='<sha>'"))?.[1] ?? '';
  for (const [reviewDecision, printed] of [
    ['', `${HEAD} main \n`],
    [null, `${HEAD} main \n`],
    ['APPROVED', `${HEAD} main APPROVED\n`],
  ]) {
    const input = JSON.stringify({ headRefOid: HEAD, baseRefName: 'main', reviewDecision });
    assert.equal(execFileSync('jq', ['-r', filter], { input, encoding: 'utf8' }), printed);
  }
});

test('a care turn looks for a branch behind before it arms', async () => {
  const turn = between(
    await readFile(CARE, 'utf8'),
    '4. **Review and Auto-merge rules',
    '**The `Head review:` line in care.**',
  );
  assertOrder(turn, '(#a-branch-behind-its-base)', 'Auto-merge is armed for a head only when');
});

test('the update turns auto-merge off first, takes the judged head and ends in a wait', async () => {
  const text = await behindSection();
  assertOrder(text, 'turn auto-merge off and read it back', 'expected_head_sha=<sha>');
  assertOrder(text, 'expected_head_sha=<sha>', 'record `waiting`');
  assert.match(text, /never on a draft or while the task is being implemented/);
  assert.match(text, /`review missing`[^\n]*update nothing[^\n]*arm/);
});

test('a moved head and a refused update start the whole care turn again', async () => {
  const text = await behindSection();
  assert.match(text, /`moved`[^\n]*start the whole care turn again, from the worktree and the auto-merge check/);
  assert.match(text, /refuses the update[^\n]*start the whole care turn again/);
  assert.match(text, /refused a second time[^\n]*ask the owner/);
});

test('a check that only marking the pull request ready re-ran is not waited for', async () => {
  const rule = await beforeHandOff();
  assert.match(rule, /only `gh pr ready` re-ran[^\n]*counts as passed/);
  assert.match(await readFile(SKILL, 'utf8'), /record `pr-armed` or `waiting`, as that file says/);
});

test('a conductor run looks for a branch behind before the ship flow arms', async () => {
  const watch = between(await readFile(SKILL, 'utf8'), '## Watch the pull request', '## Wait by ending the turn');
  assertOrder(watch, 'before the schema requests a review or arms auto-merge', '#before-the-first-hand-off');
});

test('the owner hears both ways to take a task over', async () => {
  const stop = between(await readFile(SKILL, 'utf8'), '**"Stop" or "I take this over":**', '**The conductor');
  assert.match(stop, /"In progress" and "In review" frees the slot/);
  assert.match(stop, /unassigning the agent/);
});
