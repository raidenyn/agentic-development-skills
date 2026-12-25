// The decision policy this repository keeps: the rows of the superspec-setup template and, for a conductor run, the
// rows project-conductor ships. Cells are compared, not padding: Biome formats one side and not openspec/.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const TEMPLATE = read('modules/onboarding/skills/superspec-setup/references/decision-policy.md');
const SHIPPED = read('modules/execution/skills/project-conductor/references/decision-policy-rows.md');
const REPO = read('openspec/decision-policy.md');

/** The rows of each table of a text, as trimmed cells, without the header and the separator. */
function rows(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .trim()
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim())
        .join(' | '),
    )
    .filter((row) => !row.startsWith('Situation |') && !/^:?-+:? \|/.test(row));
}

/** The text of one `## ` section of the rows file. */
const part = (heading: string): string => SHIPPED.split(`\n## ${heading}\n`)[1]!.split('\n## ')[0]!;
const squeeze = (text: string): string => text.replace(/\s+/g, ' ');

// The rows of the earlier template that are shipped unchanged.
const UNCHANGED: Array<[string, string]> = [
  ["In a conductor run: work beyond the task's size", 'Continue; there is no size stop'],
  [
    "In a conductor run: a row's action is Ask, other than Ask in the PR thread",
    "Ask in the task's T3 thread as `task-run` says; the question and the answer are recorded in the change's brainstorm file",
  ],
  [
    "In a conductor run: the task's Start section or a gate in the plan stops for the owner's decision",
    "Ask in the task's T3 thread as `task-run` says",
  ],
  [
    'In a conductor run: a criterion needs a real device or account',
    "Try the home devices; if that fails, ask as `task-run`'s Park says",
  ],
  ['In a conductor run: a question has no answer yet', 'Keep waiting; no timeout counts as consent'],
  [
    'In a conductor run: a required check still fails after 5 fix attempts for the same root cause, counted across pushes for the run',
    "Ask in the task's T3 thread as `task-run` says; `task-run` keeps the count",
  ],
  [
    'In a conductor run: a breakdown needs the owner: a blocking question, the overrun choice, a finding for a follow-up RFC, a repository that does not say how a task is started, neither a tasks folder nor a tracker, an independent review that cannot run or ends with a finding open, or an untrusted restored item',
    "Ask in the task's T3 thread as `task-run` says; the question and the answer are recorded in `conductor-questions.md` beside the milestone's plan, since an item run has no brainstorm file; the tasks that wait on it are not written and nothing is published until it is answered",
  ],
];

test('the conductor ships ten rows, seven of them as the template had them', () => {
  const shipped = rows(part('Rows'));
  assert.equal(shipped.length, 10);
  for (const [situation, action] of UNCHANGED) assert.ok(shipped.includes(`${situation} | ${action}`), situation);
  const earlier = rows(part('Earlier wording'));
  assert.equal(earlier.length, 2);
  for (const row of earlier) assert.ok(!shipped.includes(row), row);
});

test('a merge waits for the owner only when something outside the plan requires it', () => {
  // Last, because onboarding pairs the two earlier wordings with the seventh and eighth row by position.
  const row = rows(part('Rows')).at(-1)!;
  assert.match(row, /^In a conductor run: the pull request would wait for the owner before its merge \|/);
  assert.match(row, /planning files and another task's precedent do not count/);
  assert.match(row, /when only the base branch does, arm auto-merge/);
});

test("this repository's policy holds every row of the template and of the conductor", () => {
  const own = rows(REPO);
  for (const row of [...rows(TEMPLATE), ...rows(part('Rows'))]) assert.ok(own.includes(row), row);
  assert.equal(own.length, rows(TEMPLATE).length + 10, 'and no other row');
  assert.match(own.at(-1)!, /^No row fits \| Ask$/);
  const preamble = part('Preamble').replace(/^> /gm, '').trim();
  assert.ok(squeeze(REPO).includes(squeeze(preamble)));
});
