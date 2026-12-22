// The device-first rule of a criterion that needs a device or account: one test per outcome, against the Park
// section of `ask-owner-github.md`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const TASK_RUN = path.join(import.meta.dirname, '..', '..', 'skills', 'task-run');

async function park(): Promise<string> {
  const doc = await readFile(path.join(TASK_RUN, 'references', 'ask-owner-github.md'), 'utf8');
  const start = doc.indexOf('\n## Park\n');
  assert.ok(start >= 0, 'no section Park');
  return doc.slice(start);
}

test('Proved on a home device: the evidence is recorded and nothing is asked', async () => {
  const text = await park();
  assert.match(text, /load it and try to prove the criterion on a device/);
  assert.match(text, /Proved: record the evidence and go on\./);
});

test('The work fails on the device: it is fixed, not parked', async () => {
  assert.match(await park(), /It ran and failed because of the work: fix the work; that is no reason to park\./);
});

test('Home devices fail: they are tried before the owner is asked', async () => {
  const text = await park();
  assert.ok(text.indexOf('**Try the home devices.**') < text.indexOf('**Ask**'));
  assert.match(text, /Only a device or account that is not there or cannot be reached goes to step 2\./);
  assert.match(text, /^ +Parked: .+\.$/m);
});

test('No homepc skill: the task is parked at once and the reason says so', async () => {
  const text = await park();
  assert.match(text, /A host without the skill goes to step 2 at once\./);
  assert.match(text, /this host has no homepc skill\./);
  const skill = await readFile(path.join(TASK_RUN, 'SKILL.md'), 'utf8');
  assert.match(skill, /\[Park\]\(references\/ask-owner-github\.md#park\)/);
});
