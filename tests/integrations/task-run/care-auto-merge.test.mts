import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, type GhAnswer, runFence } from '../../support/doc-fence.mts';

const SKILL = path.join(fileURLToPath(new URL('../../..', import.meta.url)), 'skills', 'task-run', 'SKILL.md');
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

test('both open bullets of route 4 make the auto-merge check before the stop guard', async () => {
  const care = await readFile(CARE, 'utf8');
  assertOrder(between(care, '- **No line:**', '- **`arming <sha>` only:**'), CHECK, 'Head review stopped');
  const bare = between(care, '- **`arming <sha>` only:**', '- **`; handed off.` without');
  assertOrder(bare, CHECK, 'Head review stopped');
  assertOrder(bare, 'items 1 to 4', 'go on from entry step 2');
});

test('the apply hand-off makes the auto-merge check before the stop guard', async () => {
  const apply = between(await readFile(SKILL, 'utf8'), '**Apply.**', '**Care.**');
  assertOrder(apply, CHECK, 'Head review stopped');
  assertOrder(apply, 'items 1 to 4', 'then hand off');
  assert.match(apply, /merged the pull request at once/);
  assert.match(apply, /nothing is left to fix/);
});

test('the hand-off waits for auto-merge and for nothing that can be fixed', async () => {
  const rule = between(
    await readFile(CARE, 'utf8'),
    '**Before the hand-off.**',
    "An owner's answer to an entry question",
  );
  assertOrder(rule, CHECK, 'items 1 to 4');
  assert.match(rule, /merged the pull request at once/);
  assert.match(rule, /nothing is left to fix/);
  assert.match(rule, /send no report/);
});

test('an archived change’s draft pull request follows the draft recovery, never the care route', async () => {
  const apply = between(await readFile(SKILL, 'utf8'), '**Apply.**', '**Care.**');
  assert.match(apply, /A draft follows finalize's draft recovery, never the care route below/);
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
