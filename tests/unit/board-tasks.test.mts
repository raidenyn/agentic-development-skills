// The board task contract (design D11): both sides are compared with contracts/board-tasks/contract.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { runKind, runLine } from '../../modules/execution/src/conductor/lib/run-kind.mts';
import { createPlanner } from '../../scripts/affected.mts';
import { planningProblems, runnerProblems } from '../support/board-tasks.mts';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const contract = JSON.parse(read('contracts/board-tasks/contract.json'));
const OUTLINE = 'modules/planning/skills/rfc-breakdown/references/outline-template.md';

test('the planning skills write what the contract says', () => {
  assert.deepEqual(planningProblems(contract, read), []);
});

test('a template with another second line is named, with the run line', () => {
  const drifted = (path: string): string =>
    path === OUTLINE ? read(path).replace('<!-- run: rfc-breakdown -->', '<!-- runs: rfc-breakdown -->') : read(path);
  assert.deepEqual(planningProblems(contract, drifted), [`planning: ${OUTLINE}: <!-- run: rfc-breakdown -->`]);
});

test('a new board has the Status names of the contract, exactly spelled', () => {
  const GITHUB = 'modules/planning/skills/task-publishing/references/github-project.md';
  const old = (path: string): string =>
    path === GITHUB ? read(path).replaceAll('In progress', 'In Progress') : read(path);
  assert.ok(planningProblems(contract, old).includes(`planning: ${GITHUB}: In progress`));
});

test('every example has the first and second line its kind asks for', () => {
  for (const example of contract.examples) {
    const [first, second] = example.body.split('\n');
    assert.equal(runKind(example.phase, example.body), example.kind, example.name);
    const marker = example.kind === 'close' ? contract.planMarker : contract.taskKey;
    assert.match(first, new RegExp(marker), example.name);
    const kind = contract.kinds.find((entry: any) => entry.kind === example.kind);
    if (!kind.runLine) {
      assert.equal(example.skill, null, example.name);
      continue;
    }
    assert.equal(new RegExp(contract.runLine).exec(second)?.[1], example.skill, example.name);
    assert.equal(example.skill, contract.runs[example.kind], example.name);
    assert.ok(example.skill.length <= contract.skillMaxLength, example.name);
  }
});

test("the conductor's parser, patterns and Status names are the contract's", () => {
  assert.deepEqual(runnerProblems(contract, read, { runKind, runLine }), []);
  const renamed = (path: string): string => read(path).replaceAll("'In progress'", "'In Progress'");
  assert.deepEqual(runnerProblems(contract, renamed, { runKind, runLine }), [
    "runner: modules/execution/src/conductor/lib/board.mts: 'In progress'",
  ]);
});

test('both manifests offer the contract', () => {
  for (const name of ['planning', 'execution']) {
    const { offers } = JSON.parse(read(`modules/${name}/module.json`));
    assert.ok(offers.contracts.includes('contracts/board-tasks/'), name);
  }
});

test('an edit of either side or of the contract selects this test', () => {
  const planner = createPlanner(ROOT);
  for (const file of [
    'contracts/board-tasks/contract.json',
    'contracts/board-tasks/README.md',
    'modules/execution/skills/task-run/SKILL.md',
    'modules/execution/skills/project-conductor/templates/start.md',
    OUTLINE,
    'modules/execution/src/conductor/lib/run-kind.mts',
  ]) {
    const plan = planner.plan([file], 'edit');
    assert.ok(
      plan?.some((check) => check.includes('tests/unit/board-tasks.test.mts')),
      file,
    );
  }
});
