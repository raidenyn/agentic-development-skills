// What a search of the planning skills' texts can prove of the specs rfc-backlog-publishing, rfc-design-direction
// and milestone-task-sizing: the titles, and the wording that caused each defect being gone.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SKILLS = resolve(import.meta.dirname, '..', '..', 'skills');
const read = (path: string): string => readFileSync(join(SKILLS, path), 'utf8');
const all = (): string[] =>
  readdirSync(SKILLS, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md'));

test('a plan item and a planning item are titled by what closing them means', () => {
  const github = read('task-publishing/references/github-project.md');
  assert.ok(github.includes('--title "Complete milestone: <milestone name>"'));
  assert.ok(!github.includes('--title "Plan: <milestone name>"'));
  assert.ok(read('rfc-breakdown/references/planning-item-template.md').includes('## Plan milestone: <milestone name>'));
});

test('no contract has a stability level', () => {
  for (const file of all()) {
    assert.doesNotMatch(read(file), /frozen or provisional|frozen contract|\*\*Stability:\*\*/i, file);
  }
});

test('a task has no criteria cap and a milestone no task cap', () => {
  const skill = read('milestone-breakdown/SKILL.md');
  assert.ok(!skill.includes('Task size, acceptance criteria'));
  assert.ok(!skill.includes('Tasks per milestone'));
  assert.doesNotMatch(read('milestone-breakdown/references/task-sizing.md'), /exactly one/);
});

test('a task leaves the accepted RFC unchanged and names only an approval the person asked for', () => {
  const skill = read('milestone-breakdown/SKILL.md');
  assert.match(skill, /No task edits the accepted RFC, an "Amendments" section of an older RFC included/);
  assert.match(skill, /approval[^\n]*only when the person asked for it/);
  assert.match(read('milestone-breakdown/references/task-list-template.md'), /Never edit the accepted RFC/);
  assert.match(read('feature-rfc/references/after-acceptance.md'), /"Amendments" section/);
});

test('rfc-breakdown writes no outline', () => {
  const references = join(SKILLS, 'rfc-breakdown', 'references');
  assert.ok(!existsSync(join(references, 'outline-template.md')));
  assert.ok(!existsSync(join(references, 'breakdown-brief.md')));
  assert.doesNotMatch(read('rfc-breakdown/SKILL.md'), /Phase is "Outline"/);
});

test('a published item is released', () => {
  const skill = read('task-publishing/SKILL.md');
  assert.ok(skill.includes('Publish a breakdown'));
  assert.match(
    skill,
    /Every item this skill creates is set to Ready.*after its blocker links are written and read back/,
  );
  assert.ok(!skill.includes('whether the board has automation'));
  assert.ok(read('task-publishing/references/replace-outlines.md').startsWith('# Replace outlines'));
});

test('an unknown is not turned into a spike task', () => {
  assert.ok(!read('feature-rfc/SKILL.md').includes('as a separate task'));
  assert.ok(read('feature-rfc/SKILL.md').includes('Resolve the unknowns before you design'));
  assert.ok(read('milestone-breakdown/SKILL.md').includes('Answer unknowns now'));
  assert.ok(!read('milestone-breakdown/SKILL.md').includes('the first task is a spike'));
});
