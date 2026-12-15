// The skill texts of the workflow run path: `references/workflow-run.md`, the lines `SKILL.md`,
// `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md` add for it, and the answer template.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
const SKILLS = path.join(ROOT, 'skills');
const REFS = path.join(SKILLS, 'task-run', 'references');
const read = (...parts: string[]) => readFile(path.join(...parts), 'utf8');
const workflow = () => read(REFS, 'workflow-run.md');
const mark = () => read(REFS, 'run-mark.md');
const skill = () => read(SKILLS, 'task-run', 'SKILL.md');
const answer = () => read(SKILLS, 'project-conductor', 'templates', 'answer.md');
const continueTemplate = () => read(SKILLS, 'project-conductor', 'templates', 'continue.md');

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

/** Every phrase is in `text`. */
function assertIncludes(text: string, phrases: string[]): void {
  for (const phrase of phrases) assert.ok(text.includes(phrase), `missing: ${phrase}`);
}

/** A section of `workflow-run.md` from its heading to the next one. */
async function section(heading: string): Promise<string> {
  const doc = await workflow();
  const start = doc.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `no section ${heading}`);
  const next = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, next < 0 ? undefined : next);
}

test('SKILL.md names workflow-run.md for a Run line and stays within 85 lines', async () => {
  const text = await skill();
  assert.match(text, /`Run: <run id>`[^\n]*\[workflow-run\.md\]\(references\/workflow-run\.md\)/);
  assert.ok(text.trimEnd().split('\n').length <= 85);
  assert.match(await read(REFS, 'ask-owner-github.md'), /workflow run[^\n]*\[workflow-run\.md\]\(workflow-run\.md\)/);
  assert.match(await read(REFS, 'follow-up-github.md'), /workflow run, \[workflow-run\.md\]\(workflow-run\.md\) holds/);
});

test('workflow-run.md lists every replaced requirement and the general rule', async () => {
  const text = between(await workflow(), '## What it replaces', '## Start');
  assertIncludes(text, [
    'the phase report after planning',
    'the care part of Hand-offs',
    'the care entry after arming',
    'the care report line',
    'the `watch_pull_request` wait and the foreground `gh pr checks --watch`',
    'the stops that wait for the owner',
    "the owner question of the task's Start section",
    'the owner question of a failed follow-up write',
    'the telling apart and routing of messages in a conductor run',
    'in a restarted attempt, the watch, care entry and care report',
    'the waiting of the clean-worktree check',
    "As a general rule, every phase report, care report, care entry, pull request watch, foreground checks wait, owner question by issue comment, label or `waiting` hand-off, and wait for an owner's message in the thread is replaced by the matching step result.",
  ]);
});

test('every agent step ends with one result, after the hand-off', async () => {
  const text = await section('Every agent step ends with one result');
  assertIncludes(text, [
    'exactly one step result, given with `t3_submit_output`',
    '{"kind":"done","phase":"plan","head":"<sha>"}',
    '"phase":"implement","head":"<sha>","pullRequest":"<url>"',
    '{"kind":"question","text":"<the question>"}',
    '"parked":"<the reason of the Parked line>"',
    '{"kind":"waiting","for":"<what you wait for>"}',
    '{"kind":"stopped","reason":"<why>"}',
    'Without a mark (a stop before it is written), give the result and record nothing.',
  ]);
  assertOrder(text, "first record the hand-off of the result's kind", 'Record it just before the result is given');
  assertOrder(text, '`step-done`, `step-waiting` or `step-stopped`', '`step-question` by its command');
});

test('no watch and no report', async () => {
  const text = await section('No report and no watch');
  assert.match(text, /Send no phase report and no care report, make no care entry, and call no `watch_pull_request`\./);
  assert.equal(text.split('watch_pull_request').length - 1, 1, 'watch_pull_request only in the call-no sentence');
  assert.equal(text.split('phase report').length - 1, 1, 'phase report only as not sent');
  assertIncludes(text, ['return `waiting` for it', '{"kind":"waiting","for":"checks"}', 'The run watches them']);
});

test("a person's message starts no task work", async () => {
  const text = await section("Only the run's messages");
  assertIncludes(text, [
    "a message of the run: one whose `Run:` line equals the mark's `run`",
    "that the host shows as the run's, not as a person's",
    "also the owner's and also one that quotes a run's message",
    'starts no task work',
    'the owner controls this task from the board thread or the Workflows page',
    'end the turn with no result',
    "Where the agent's provider does not show a message's role, the `Run:` line, matched against the mark's `run` after the first message, is the only check.",
  ]);
});

test('the start instruction is accepted by its Run line and role before the mark exists', async () => {
  const text = await section('Start');
  assertIncludes(text, [
    "accepted by its `Run:` line and the host showing it as the run's message (role `system`), not a person's",
    '`git branch --show-current` must print `Branch`',
    'A failed check writes no mark and returns `stopped` with the reason.',
  ]);
  assertOrder(text, 'accepted by its `Run:` line', 'Write the mark with `run`');
  assertOrder(text, 'must print `Branch`', 'Write the mark with `run`');
});

test('the first message may be the apply instruction of a restarted thread', async () => {
  assertIncludes(await section('Start'), [
    'A thread of attempt 2 or more may open with the apply instruction of [Restarted attempt](#restarted-attempt) instead; that instruction follows that section and never writes a `plan` mark.',
  ]);
  assertIncludes(await section('Restarted attempt'), [
    'The first message of a thread may be the apply instruction of an attempt of 2 or more, not only the start instruction.',
    "`Head` must be the branch's remote head",
    'writes the mark with phase `implement`',
    'resume `finalize` of the schema at its first step that is not done',
  ]);
});

test("an earlier attempt's mark is replaced and any other mark stops the thread", async () => {
  const restarted = await section('Restarted attempt');
  assertIncludes(restarted, [
    'replaces the mark an earlier attempt of the same issue left in the worktree',
    'never matches it against this `Run:` line',
    'Any other mark stops the thread and stays unchanged',
    'holds another `Run:`',
    'another issue',
    'a later attempt',
    "no `step-stopped` is recorded in an earlier attempt's mark",
  ]);
});

test('the fresh-session message is answered ready with no tool', async () => {
  const text = await section("Only the run's messages");
  assertIncludes(text, [
    'The fresh-session message**, with its `Run:` and `Switch:` lines',
    'Answer it by its form, whatever its role: reply `ready`, call no tool and give no result.',
  ]);
});

test('the signal-only turn returns no result and records nothing', async () => {
  const doc = await workflow();
  assertIncludes(between(doc, '## Every agent step', '## No report'), [
    'Two turns return no result and record nothing: the turn that only signals a finished wait',
    'and the reply to the fresh-session message',
  ]);
  assertIncludes(await section('No report and no watch'), [
    "t3 workflow signal --workflow project-conductor-task --channel <channel> '<json>'",
    'no other work and no result',
  ]);
});

test('the hand-off is reset on answer, continue and apply messages, before work and after the match', async () => {
  const text = await section('Questions');
  assertIncludes(text, [
    'Every message of the run that starts task work (an answer, a continue message, the apply message) first sets `handoff` and `question` back to `null`, before the work.',
    'the one that starts `reset=null;`',
    'the apply message does it with its rewrite of the mark',
  ]);
  const answered = between(text, '**The answer.**', 'Then go on in the phase');
  assertOrder(answered, 'Before changing anything, check', 'Otherwise reset the mark');
  assertOrder(answered, "its `Run:` line equals the mark's `run`", 'Otherwise reset the mark');
  assertOrder(answered, "`Launch key:` line equals the mark's `launchKey`", 'Otherwise reset the mark');
  assertOrder(answered, 'Otherwise reset the mark', 'record the answer');
});

test('the answer template checks the run, then resets the mark, then goes on', async () => {
  const text = await answer();
  assertOrder(text, "Check that this message is your run's", "then set the run mark's hand-off back to null");
  assertIncludes(text, [
    '`Run:` and `Launch key:` lines match the run mark',
    'before changing anything',
    'Launch key: {{launchKey}}',
    'Run: {{runId}}',
    'return the result `stopped` with the reason',
    'Post no answer comment and change no label.',
  ]);
  assertOrder(text, "then set the run mark's hand-off back to null", 'The owner answered the question of this run.');
});

test('the continue template checks the run and stops on a mismatch before it resets the mark', async () => {
  const text = await continueTemplate();
  assertOrder(text, "Check that this message is your run's", 'when either differs, change nothing');
  assertOrder(text, 'return the result `stopped` with the reason', "then set the run mark's hand-off back to null");
  assertIncludes(text, ['Launch key: {{repo}}#{{issue}} attempt {{attempt}}', 'Run: {{runId}}']);
});

test('a continue message is checked as the answer is before its reset', async () => {
  const text = await section('Questions');
  assertIncludes(text, [
    "a continue message is checked as the answer is (below): its `Run:` line equals the mark's `run` and its `Launch key:` line the mark's `launchKey`; when either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason.",
  ]);
});

test('a mismatched answer changes nothing and a takeover returns stopped', async () => {
  const text = await section('Questions');
  assertIncludes(text, [
    'When either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason.',
    'record the answer, do no further task work, record `step-stopped` and return `{"kind":"stopped","reason":"taken over"}`',
  ]);
});

test('a reconcile stop posts nothing and returns question, not waiting', async () => {
  const text = await section('Questions');
  assertIncludes(text, [
    'Ask the owner by returning `question`; never wait for the owner inside a turn. Post no question comment and change no label.',
    "it sets `handoff` to `step-question` and `question` to the question's short text",
    'as [Ask](ask-owner-github.md#ask) step 6 says',
    'Then return the `question` result.',
  ]);
  assertIncludes(await workflow(), ["the owner question of the task's Start section"]);
});

test('a blocked turn end is answered by the hand-off and the result', async () => {
  assertIncludes(await section('Every agent step ends with one result'), [
    'When the stop hook blocks a turn end, record the hand-off and, when no result was given in this turn, give the step result.',
  ]);
});

test('both engine correction prompts are answered by the hand-off and the result', async () => {
  const text = await section('Every agent step ends with one result');
  assertIncludes(text, [
    '"Your turn ended without an accepted result',
    'call `t3_submit_output` now"',
    '"The result you submitted does not fit: <reason>',
    'call `t3_submit_output` again with a corrected result"',
    'They carry no `Run:` line and still belong to the run.',
    'Answer one by recording the hand-off and submitting the result, with no other work.',
  ]);
});

test('plain stops return stopped, and a failed branch check writes no mark', async () => {
  const doc = await workflow();
  const plain = await section('Plain stops');
  assertIncludes(plain, [
    'A plain stop (a stop before the mark, a failed worktree check, a failed follow-up write) is returned as `{"kind":"stopped","reason":"<why>"}`',
    'with `step-stopped` recorded first when a mark exists',
    'Write nothing more.',
  ]);
  assertIncludes(await section('Start'), ['A failed check writes no mark and returns `stopped` with the reason.']);
  assert.ok(
    doc.includes('A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.'),
  );
});

test('the fix bound and park return question', async () => {
  const text = between(await workflow(), 'Every other conductor-run rule holds', '## Start');
  assertIncludes(text, [
    'then return `question` with `parked`',
    'at the bound, return `question` and push no further fix',
    'a takeover there writes nothing to the pull request',
  ]);
});

test('one pull request is reused and the follow-up comes before it', async () => {
  const text = await section('One pull request and follow-ups');
  assertIncludes(text, [
    'update it and open no second one',
    'created and read back by [follow-up-github.md](follow-up-github.md), every blocker kept, before the pull request opens',
    'a failed follow-up write ends the turn as `stopped`, with `step-stopped` recorded first, and no pull request is opened',
  ]);
  assertOrder(text, 'update it and open no second one', 'before the pull request opens');
});

test('a mark with conductorThread routes as a run of the conductor thread, also after compaction', async () => {
  const text = await section('When this applies');
  assertIncludes(text, [
    'a mark holding `run` marks a workflow run, and a mark holding `conductorThread` a run of the conductor thread',
    'follows `../SKILL.md` and its other references unchanged, also after compaction, when no instruction lines are in context',
    'a pull request wake in such a thread is routed as before',
  ]);
});

// The documented commands of run-mark.md, run in a temp folder with `git init`.
const MARK_FILE = ['.git', 'agent-harness', 'conductor-run.json'];

async function prepareRepo(dir: string, existing?: Record<string, unknown>): Promise<void> {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  if (existing === undefined) return;
  const file = path.join(dir, ...MARK_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(existing));
}

const START_FILL = {
  '<Issue>': 'https://github.com/o/r/issues/7',
  '<Launch key>': 'o/r#7 attempt 1',
  '<Run>': '8a0d',
  '<Review model>': 'a/b#high',
  '<Review rounds>': '5',
};

/** Run a fence of run-mark.md and return the mark it leaves, parsed. */
async function runMark(first: string, fill: Record<string, string>, existing?: Record<string, unknown>) {
  const run = await runFence(
    fenceStartingWith(await mark(), first),
    fill,
    {},
    { prepare: (d) => prepareRepo(d, existing) },
  );
  try {
    assert.equal(run.code, 0);
    return JSON.parse(await readFile(path.join(run.dir, ...MARK_FILE), 'utf8')) as Record<string, unknown>;
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

for (const phase of ['plan', 'implement']) {
  test(`the run= command writes a ${phase} mark with run and no conductorThread`, async () => {
    const written = await runMark("run='<Run>';", { ...START_FILL, '<plan|implement>': phase });
    assert.deepEqual(written, {
      issue: 'https://github.com/o/r/issues/7',
      launchKey: 'o/r#7 attempt 1',
      attempt: 1,
      run: '8a0d',
      phase,
      reviewModel: 'a/b#high',
      reviewRounds: 5,
      handoff: null,
      question: null,
    });
    assert.ok(!('conductorThread' in written));
  });
}

const MARKED = { run: '8a0d', phase: 'plan', handoff: null, question: null };

test('the step-question command records the question, with a quote written as the text says', async () => {
  const written = await runMark("asked='<Question>';", { '<Question>': "Which one isn'\\''t done?" }, MARKED);
  assert.equal(written.handoff, 'step-question');
  assert.equal(written.question, "Which one isn't done?");
  assert.equal(written.run, '8a0d');
});

test('the reset command sets handoff and question to null', async () => {
  const written = await runMark('reset=null;', {}, { ...MARKED, handoff: 'step-question', question: 'Which?' });
  assert.deepEqual(written, MARKED);
});

test('the apply instruction rewrites the mark with the run= command', async () => {
  const start = await section('Start');
  assertIncludes(start, [
    "The apply instruction makes its branch and `Head` checks as Hand-offs › Apply says, then rewrites the mark with the same `run='<Run>';` command and phase `implement`, never with the command that writes `conductorThread`.",
    'A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.',
  ]);
  assertOrder(start, 'Write the mark with `run`', 'The apply instruction makes its branch and `Head` checks');
  const restarted = await section('Restarted attempt');
  assertIncludes(restarted, [
    "writes the mark with phase `implement`, by the `run='<Run>';` command",
    'never rewrites the mark with the command that writes `conductorThread`',
    "no `step-stopped` is recorded in an earlier attempt's mark",
    "A failed check writes no mark, leaves an earlier attempt's mark as it is, and returns `stopped` with the reason",
  ]);
  assert.ok(
    !restarted.includes('A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.'),
    'a restarted attempt must not record step-stopped in an earlier attempt mark',
  );
});

test('each workflow command starts exactly one fence, after the existing ones', async () => {
  const text = await mark();
  const tokens = ["run='<Run>';", "asked='<Question>';", 'reset=null;'];
  const starts = tokens.map((token) => {
    const at = text.indexOf(`\`\`\`bash\n${token}`);
    assert.ok(at >= 0, `no fence starts with ${token}`);
    assert.equal(text.indexOf(`\`\`\`bash\n${token}`, at + 1), -1, `two fences start with ${token}`);
    return at;
  });
  const existing = ['mark="$(git rev-parse', 'refreshed=']
    .map((token) => text.lastIndexOf(`\`\`\`bash\n${token}`))
    .filter((at) => at >= 0);
  assert.equal(existing.length, 2);
  assert.ok(Math.min(...starts) > Math.max(...existing));
});
