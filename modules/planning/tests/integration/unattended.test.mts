// Unattended mode of the breakdown skills (spec unattended-breakdown-runs): the sections the contract asks for,
// no name of a runner in any planning file, and the follow-up commands of the close run, run on a fake gh.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

import { planningProblems } from '../../../../tests/support/board-tasks.mts';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';
import type { FenceOptions } from '../../../../tests/support/doc-fence.mts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
const SKILLS = join(ROOT, 'modules', 'planning', 'skills');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const contract = JSON.parse(read('contracts/board-tasks/contract.json'));
const CLOSE = read('modules/planning/skills/milestone-breakdown/references/unattended-close.md');

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

test('each planning skill that a run uses has the section and its Needs line', () => {
  assert.deepEqual(planningProblems(contract, read), []);
  const without = (path: string): string => read(path).replace('\nNeeds: ', '\nRequires: ');
  const named = planningProblems(contract, without).filter((problem) => problem.includes('Needs: '));
  assert.equal(named.length, 3, named.join('\n'));
});

test('no planning skill names a runner', () => {
  const files = readdirSync(SKILLS, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md'));
  assert.ok(files.length > 5);
  for (const file of files) {
    const text = readFileSync(join(SKILLS, file), 'utf8').replaceAll('conductor-questions.md', '');
    for (const name of [/conductor/i, /task-run/i, /run[ -]mark/i]) assert.doesNotMatch(text, name, file);
  }
});

const PREFIX = 'rfc/two';
const key = (number: number): string => `<!-- task: ${PREFIX}/${number} -->`;

/** Runs the fence that starts with `# follow-up:<name>`, `<tmp>` being its own folder. */
async function step(name: string, files: Record<string, string>, options: FenceOptions) {
  const script = fenceStartingWith(CLOSE, `# follow-up:${name}\n`);
  const fill = {
    '<tmp>': '.',
    '<repo>': 'o/r',
    '<prefix>': PREFIX,
    '<next>': '4',
    '<follow-up url>': 'https://github.com/o/r/issues/9',
    '<follow-up>': '9',
    '<plan issue>': '5',
    '<milestone title>': 'Two',
    '<title>': 'Fix the watch',
    '<board n>': '3',
    '<board owner>': 'o',
    '<project id>': 'P',
    '<follow-up item>': 'I',
    '<field id>': 'F',
    '<option id>': 'B',
  };
  const run = await runFence(script, fill, files, options);
  dirs.push(run.dir);
  assert.equal(run.code, 0, run.out);
  return run;
}

test('the follow-up is numbered one above the highest key under the prefix', async () => {
  const keys = `7\t${key(1)}\n8\t${key(3)}\n2\t<!-- task: rfc/one/9 -->\n`;
  const run = await step('keys', {}, { ghAnswers: [keys] });
  assert.equal(run.out.trim(), '3');
  assert.match(run.ghCalls[0]!, /^api --paginate repos\/o\/r\/issues\?state=all/);
});

test('the follow-up is created and read back, then linked to the plan item only', async () => {
  const created = await step('create', { 'body.md': `${key(4)}\n` }, { ghAnswers: ['url\n'] });
  assert.match(created.ghCalls[0]!, /^issue create --repo o\/r --title Fix the watch --milestone Two /);
  const back = await step('read-back', {}, { ghAnswers: ['["Two"]\n'] });
  assert.match(back.ghCalls[0]!, /^issue view 9 --repo o\/r /);

  const linked = await step('links', {}, {});
  assert.deepEqual(
    linked.ghCalls.map((call) => call.split(' --jq')[0]),
    [
      'issue edit 5 --repo o/r --add-sub-issue 9',
      'issue edit 5 --repo o/r --add-blocked-by https://github.com/o/r/issues/9',
      'api --paginate repos/o/r/issues/5/sub_issues?per_page=100',
      'api --paginate repos/o/r/issues/5/dependencies/blocked_by?per_page=100',
    ],
  );
});

test('the follow-up is released last, after its links and the key check', () => {
  const order = ['create', 'board', 'links', 'collision', 'renumber', 'status'];
  const at = order.map((name) => CLOSE.indexOf(`# follow-up:${name}\n`));
  assert.ok(at[0]! > 0);
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
  );
  const release = CLOSE.slice(CLOSE.indexOf('**Release it.**'), at.at(-1));
  assert.match(
    release,
    /Set Status Ready only when this attempt created it, or when it has no Status or is in Backlog/,
  );
  assert.match(CLOSE, /`<option id>` of its Ready option/);
  assert.match(CLOSE, /Copy no Phase or Area/);
});

test('the follow-up goes on the board and gets its Status, read back', async () => {
  const added = await step('board', {}, {});
  assert.match(added.ghCalls[0]!, /^project item-add 3 --owner o --url https:\/\/github.com\/o\/r\/issues\/9 /);
  const set = await step('status', {}, {});
  assert.equal(set.ghCalls[0], 'project item-edit --project-id P --id I --field-id F --single-select-option-id B');
  assert.match(set.ghCalls[1]!, /^project item-list 3 --owner o /);
});

test('a key another issue holds is found, and the new issue is renumbered once before the owner is asked', async () => {
  const taken = await step('collision', {}, { ghAnswers: [`8\t${key(4)}\n9\t${key(4)}\n`] });
  assert.equal(taken.out.trim(), '8');
  const free = await step('collision', {}, { ghAnswers: [`9\t${key(4)}\n`] });
  assert.equal(free.out.trim(), '');

  const renumbered = await step('renumber', {}, { ghAnswers: ['<!-- task: rfc/two/3 -->\n\n## Fix\n'] });
  assert.equal(readFileSync(join(renumbered.dir, 'renumbered.md'), 'utf8'), `${key(4)}\n\n## Fix\n`);
  assert.match(renumbered.ghCalls[1]!, /^issue edit 9 --repo o\/r --body-file \.\/renumbered\.md$/);
  assert.match(CLOSE.replace(/\s+/g, ' '), /A second collision is asked through the runner/);
});

test('a close counts only the yes given where the run asked, and closes in one order', () => {
  assert.match(CLOSE, /Only the owner's answer counts, given where the run asked, after the entry was shown there/);
  assert.match(CLOSE, /an issue comment, a notice, another session/);
  const order = [
    "step 2 (the plan item's body)",
    "step 4 (the tracker milestone's close)",
    "step 3 (the plan item's close",
  ];
  const at = order.map((step) => CLOSE.indexOf(step));
  assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, at.join(' '));
});
