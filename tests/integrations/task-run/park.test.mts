// The device-first rule of a criterion that needs a device or account: one test per outcome, against the Park
// section of `ask-owner-github.md` and the workflow run's question rule.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const REFS = path.join(import.meta.dirname, '..', '..', '..', 'skills', 'task-run', 'references');
const ask = () => readFile(path.join(REFS, 'ask-owner-github.md'), 'utf8');
const workflow = () => readFile(path.join(REFS, 'workflow-run.md'), 'utf8');

/** The text from `from` up to `to`, both of which must be there. */
function between(doc: string, from: string, to: string): string {
  const start = doc.indexOf(from);
  const end = doc.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `section not found: ${from}`);
  return doc.slice(start, end);
}

const park = async () => between(`${await ask()}\n## end`, '## Park', '## end');

test('the access works: the criterion is proved on a device and the task goes on', async () => {
  const text = await park();
  assert.match(text, /load it and try to prove the criterion on a device/);
  assert.match(text, /Proved: record the evidence and go on; nothing is parked\./);
  assert.match(await workflow(), /try the home devices first, then return `question` with `parked`/);
});

test('a criterion that fails on the device because of the work is fixed, not parked', async () => {
  assert.match(
    await park(),
    /The criterion ran and failed because of the work: fix the work; that is not a reason to park\./,
  );
});

test('home devices that fail are tried before the task is parked', async () => {
  const text = await park();
  assert.match(text, /Only a device or account that is not there or cannot be reached goes to step 2\./);
  assert.match(text, /Parked: <reason>\./);
  assert.match(text, /`<reason>` is one line that says what is missing and what was tried/);
});

test('a host without homepc parks at once and the question carries parked', async () => {
  const text = await park();
  assert.match(text, /A host without the skill goes to step 2 at once\./);
  assert.match(text, /Parked: the criterion needs an Android phone, and this host has no homepc skill\./);
  const rules = await workflow();
  assert.match(rules, /return `question` with `parked`/);
  assert.match(rules, /"parked":"<the reason of the Parked line>"/);
});
