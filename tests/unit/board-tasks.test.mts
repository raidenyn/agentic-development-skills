// The board task contract (design D11): both sides are compared with contracts/board-tasks/contract.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { runKind } from '../../modules/execution/src/conductor/lib/run-kind.mts';
import { parseSettings } from '../../modules/execution/src/conductor/lib/settings.mts';
import { createPlanner } from '../../scripts/affected.mts';
import { planningProblems, runnerProblems } from '../support/board-tasks.mts';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const contract = JSON.parse(read('contracts/board-tasks/contract.json'));
const PLANNING_ITEM = 'modules/planning/skills/rfc-breakdown/references/planning-item-template.md';

test('the planning skills write what the contract says', () => {
  assert.deepEqual(planningProblems(contract, read), []);
});

test('a template with a run line is named', () => {
  const line = '<!-- run: rfc-breakdown -->';
  const drifted = (path: string): string =>
    path === PLANNING_ITEM ? read(path).replace(/^(<!-- task: .*)$/m, `$1\n${line}`) : read(path);
  assert.deepEqual(planningProblems(contract, drifted), [`planning: ${PLANNING_ITEM}: ${line}`]);
});

test('the planning item template tells no one to keep a skill in the item', () => {
  assert.doesNotMatch(read(PLANNING_ITEM), /names the skill that runs/);
});

test('a Phase option or a settings line that differs is named with its file', () => {
  const GITHUB = 'modules/planning/skills/task-publishing/references/github-project.md';
  const PUBLISHING = 'modules/planning/skills/task-publishing/SKILL.md';
  const closing = (path: string): string => {
    if (path === GITHUB) return read(path).replace('Planning,Close"', 'Planning,Closing"');
    return path === PUBLISHING ? read(path).replace('skill.Outline: task-publishing', 'skill.Outline: x') : read(path);
  };
  assert.deepEqual(planningProblems(contract, closing), [
    `planning: ${PUBLISHING}: skill.Outline: task-publishing`,
    `planning: ${GITHUB}: Close`,
  ]);
});

test('a new board has the Status names of the contract, exactly spelled', () => {
  const GITHUB = 'modules/planning/skills/task-publishing/references/github-project.md';
  const old = (path: string): string =>
    path === GITHUB ? read(path).replaceAll('In progress', 'In Progress') : read(path);
  assert.ok(planningProblems(contract, old).includes(`planning: ${GITHUB}: In progress`));
});

test('the conductor tells the kind of every example, and an issue without a marker or a Phase is a task', () => {
  for (const example of contract.examples) {
    assert.equal(runKind(example.phase, example.body), example.kind, example.name);
  }
  assert.ok(contract.examples.some((e: any) => e.phase === null && !e.body.includes('<!--') && e.kind === 'task'));
});

test('every kind but a task has a Phase, a settings line and a skill the planning side ships', () => {
  for (const { kind, phase, setting } of contract.kinds) {
    assert.equal(setting, phase === null ? null : `skill.${phase}`, kind);
    if (phase === null) continue;
    assert.match(contract.runs[kind], new RegExp(contract.skillPattern), kind);
    assert.ok(contract.runs[kind].length <= contract.skillMaxLength, kind);
  }
});

test('a settings line the conductor does not know is named', () => {
  const kinds = contract.kinds.map((k: any) => (k.kind === 'close' ? { ...k, setting: 'skill.Closing' } : k));
  const file = 'runner: modules/execution/src/conductor/lib/settings.mts';
  assert.deepEqual(runnerProblems({ ...contract, kinds }, read, { runKind, parseSettings }), [
    `${file}: skill.Closing`,
    `${file}: unknown-key:skill.Closing`,
  ]);
});

test("the conductor's parser, patterns and Status names are the contract's", () => {
  assert.deepEqual(runnerProblems(contract, read, { runKind, parseSettings }), []);
  const renamed = (path: string): string => read(path).replaceAll("'In progress'", "'In Progress'");
  assert.deepEqual(runnerProblems(contract, renamed, { runKind, parseSettings }), [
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
    PLANNING_ITEM,
    'modules/execution/src/conductor/lib/run-kind.mts',
  ]) {
    const plan = planner.plan([file], 'edit');
    assert.ok(
      plan?.some((check) => check.includes('tests/unit/board-tasks.test.mts')),
      file,
    );
  }
});
