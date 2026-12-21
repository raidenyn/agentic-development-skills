// The skill texts of the workflow run path: `references/workflow-run.md`, the lines `SKILL.md`,
// `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md` add for it, and the answer template.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fenceStartingWith, runFence } from '../support/doc-fence.mts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..', '..');
const SKILLS = path.join(ROOT, 'modules', 'execution', 'skills');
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
  assert.match(await read(REFS, 'ask-owner-github.md'), /\[workflow-run\.md\]\(workflow-run\.md#questions\)/);
  assert.match(await read(REFS, 'follow-up-github.md'), /\[workflow-run\.md\]\(workflow-run\.md#plain-stops\)/);
});

/** The skill's markdown files, by path relative to the skill folder. */
async function skillFiles(): Promise<Map<string, string>> {
  const names = ['SKILL.md', ...(await readdir(REFS)).map((name) => path.join('references', name))];
  const texts = await Promise.all(names.map((name) => read(SKILLS, 'task-run', name)));
  return new Map(names.map((name, i) => [name, texts[i]!]));
}

test('SKILL.md says what older texts mean now, and only it names the phase report', async () => {
  assertIncludes(await skill(), [
    '"ask in the task\'s T3 thread as `task-run` says" is the `question` result',
    '"`task-run`\'s phase report" is the `done` result',
    "The issue copy and the label `blocked` are the run's writes, and a waiting run keeps its slot, whatever those texts say.",
  ]);
  for (const [name, text] of await skillFiles()) {
    if (name !== 'SKILL.md') assert.doesNotMatch(text, /phase report/i, name);
  }
});

test('an instruction without Run starts nothing, and a mark without run is a leftover', async () => {
  assertIncludes(await skill(), [
    'An instruction without a `Run:` line starts no task work and writes no mark: say that the line is missing and end the turn.',
    'A mark without `run` is a leftover of an earlier version.',
    'the owner controls the task from the board thread or the Workflows page',
    'An instruction of a later attempt with a `Run:` line replaces such a mark',
  ]);
});

test('waiting on checks is waiting for checks, and only required checks are waited for', async () => {
  assertIncludes(await skill(), [
    'return `waiting` for `checks`',
    'with none required there is no check to wait for',
    'checks that are not required are not waited for',
  ]);
});

const FORBIDS_A_WATCH = 'Call no `watch_pull_request` and run no `gh pr checks --watch`: the run watches the checks.';

test('no file of the skill names what the conductor thread used', async () => {
  assert.ok((await skill()).includes(FORBIDS_A_WATCH));
  for (const [name, text] of await skillFiles()) {
    const rest = text.replace(FORBIDS_A_WATCH, '');
    assert.doesNotMatch(rest, /conductor thread|care report|entry line|watch_pull_request|gh pr checks --watch/i, name);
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
  assertIncludes(text, [
    'Send no message to another thread, and call no pull request watch.',
    'return `waiting` for it',
    '{"kind":"waiting","for":"checks"}',
    'The run watches them',
  ]);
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
    'as [Record a question](ask-owner-github.md#record-a-question) says',
    'Then return the `question` result.',
  ]);
  assert.match(await skill(), /\*\*Stops\.\*\* Any stop that waits for the owner's decision, from the task's Start/);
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
  const text = await section('Rules of the run');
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
    "The apply instruction makes its branch and `Head` checks as Hand-offs › Apply says, then rewrites the mark with the same `run='<Run>';` command and phase `implement`.",
    'A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.',
  ]);
  assertOrder(start, 'Write the mark with `run`', 'The apply instruction makes its branch and `Head` checks');
  const restarted = await section('Restarted attempt');
  assertIncludes(restarted, [
    "writes the mark with phase `implement`, by the `run='<Run>';` command",
    "no `step-stopped` is recorded in an earlier attempt's mark",
    "A failed check writes no mark, leaves an earlier attempt's mark as it is, and returns `stopped` with the reason",
  ]);
  assert.ok(
    !restarted.includes('A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.'),
    'a restarted attempt must not record step-stopped in an earlier attempt mark',
  );
});

test('each mark command starts exactly one fence', async () => {
  const text = await mark();
  for (const token of ["run='<Run>';", "asked='<Question>';", 'reset=null;']) {
    const at = text.indexOf(`\`\`\`bash\n${token}`);
    assert.ok(at >= 0, `no fence starts with ${token}`);
    assert.equal(text.indexOf(`\`\`\`bash\n${token}`, at + 1), -1, `two fences start with ${token}`);
  }
});
