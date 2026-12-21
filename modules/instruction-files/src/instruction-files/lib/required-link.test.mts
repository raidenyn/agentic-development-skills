// One required symlink judged from the snapshot, porting veles's `_check_required_link` and
// `_link_standin`: each state of the index and the worktree, with veles's exact messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding, Severity } from './finding.types.mts';
import { requiredLink } from './required-link.mts';

const PATH = '.claude/rules';
const TARGET = '../.agents/rules';
const WRONG = '../.agents/rulez';

const STAND_IN =
  'is not a symlink in this checkout; set `core.symlinks=true` and enable Developer Mode on Windows so git checks the link out';

function finding(severity: Severity, message: string): Finding {
  return { severity, path: PATH, message };
}

test('a missing required link is an error', () => {
  assert.deepEqual(requiredLink(memorySnapshot({}), PATH, TARGET), [
    finding('error', `is missing; expected a symlink to \`${TARGET}\``),
  ]);
});

test('an untracked link with the right target passes', () => {
  const snap = memorySnapshot({ untrackedLinks: { [PATH]: TARGET } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), []);
});

test('an untracked link with a wrong target is an error', () => {
  const snap = memorySnapshot({ untrackedLinks: { [PATH]: WRONG } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', `points to \`${WRONG}\`; expected \`${TARGET}\``),
  ]);
});

test('an untracked real directory is an error', () => {
  const snap = memorySnapshot({ dirs: [PATH] });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', `is a real directory, not a symlink to \`${TARGET}\``),
  ]);
});

test('an untracked regular file is a stand-in: error on linux, warning on win32', () => {
  const spec = { files: { [PATH]: TARGET }, untracked: [PATH] };
  const linux = memorySnapshot({ ...spec, platform: 'linux' });
  assert.deepEqual(requiredLink(linux, PATH, TARGET), [finding('error', STAND_IN)]);
  const win32 = memorySnapshot({ ...spec, platform: 'win32' });
  assert.deepEqual(requiredLink(win32, PATH, TARGET), [finding('warning', STAND_IN)]);
});

test('a link tracked as a regular file is an error', () => {
  const snap = memorySnapshot({ files: { [PATH]: TARGET } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', `is committed as a regular file, not a symlink to \`${TARGET}\``),
  ]);
});

test('a tracked link with the right target passes', () => {
  const snap = memorySnapshot({ links: { [PATH]: TARGET } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), []);
});

test('a tracked link with a wrong target is an error', () => {
  const snap = memorySnapshot({ links: { [PATH]: WRONG } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', `points to \`${WRONG}\`; expected \`${TARGET}\``),
  ]);
});

test('a tracked link absent from the worktree is an error', () => {
  const snap = memorySnapshot({ committedLinks: { [PATH]: TARGET } });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', `is missing from the worktree; expected a symlink to \`${TARGET}\``),
  ]);
});

test('a tracked link checked out as a stand-in with the right committed target is one finding', () => {
  const snap = memorySnapshot({
    standIns: { [PATH]: { content: TARGET, target: TARGET } },
    platform: 'linux',
  });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [finding('error', STAND_IN)]);
});

test('a tracked link checked out as a stand-in with a wrong committed target also points to it', () => {
  const snap = memorySnapshot({
    standIns: { [PATH]: { content: WRONG, target: WRONG } },
    platform: 'linux',
  });
  assert.deepEqual(requiredLink(snap, PATH, TARGET), [
    finding('error', STAND_IN),
    finding('error', `points to \`${WRONG}\`; expected \`${TARGET}\``),
  ]);
});
