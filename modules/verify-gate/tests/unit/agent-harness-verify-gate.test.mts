// The day-to-day skill test (design D4): no setup sections and no setup skill name, the working content
// an agent needs while it uses an installed gate, and the untrusted-checkout warning. It reads the
// checked-in SKILL.md, so a setup section that creeps back or a lost trace outcome fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_TEST_FILES } from '../../src/verify-gate/lib/guard.mts';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-verify-gate', 'SKILL.md');
const TEXT = readFileSync(SKILL, 'utf8');

function hasHeading(title: string): boolean {
  return TEXT.split('\n').includes(`## ${title}`);
}

test('the skill has no Onboard, Update or Remove section', () => {
  for (const line of TEXT.split('\n')) {
    for (const title of ['Onboard', 'Update', 'Remove']) {
      assert.ok(!line.startsWith(`## ${title}`), `still has the section "${line}"`);
    }
  }
});

test('the skill says that setup and updates come from the onboarding module', () => {
  assert.ok(
    TEXT.includes('Setting up, updating or removing the tool belongs to the onboarding module'),
    'the skill does not point a reader at the onboarding module for setup and updates',
  );
});

test('the skill names no setup skill', () => {
  assert.ok(!TEXT.includes('harness-setup'), 'a day-to-day skill must not name harness-setup');
});

test('the skill warns to read the harness settings and tools of an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find(
    (paragraph) => paragraph.includes('Before starting an agent in') && paragraph.includes('.agents/harness.json'),
  );
  assert.ok(warning, 'no paragraph warns before starting an agent in a clone you do not trust');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});

test('the skill has the Check section with its check command', () => {
  assert.ok(hasHeading('Check'), 'missing the "## Check" section');
  assert.ok(TEXT.includes('node .agents/harness/verify-gate/cli.mjs check'), 'the Check section has no command');
});

test('the skill keeps what an agent meets at work', () => {
  assert.ok(TEXT.includes('edit-skipped'), 'the skill no longer names the edit-skipped trace outcome');
});

test('the skill teaches the two levels, their variables and their proofs', () => {
  assert.ok(hasHeading('Two levels'), 'missing the "## Two levels" section');
  for (const text of [
    'VERIFY_PENDING_FILES',
    'verify-task-end-pass',
    'cli.mjs run task-end',
    '`gates`',
    'PR proof requires a clean checkout.',
  ])
    assert.ok(TEXT.includes(text), `the skill does not mention ${text}`);
});

test('the description loads the skill for levels and pending files', () => {
  const description = /^description: "(.*)"$/m.exec(TEXT)?.[1] ?? '';
  assert.match(description, /gates/);
  assert.match(description, /VERIFY_PENDING_FILES/);
  const market = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../../.claude-plugin/marketplace.json'), 'utf8'),
  );
  const entry = market.plugins.find((p: { name: string }) => p.name === 'agent-harness-verify-gate');
  assert.equal(entry.description, description);
});

test('the skill explains flagged passes, the built-in globs and how to accept', () => {
  assert.ok(hasHeading('Flagged passes'), 'missing the "## Flagged passes" section');
  for (const text of ['testFiles', 'cli.mjs accept --reason', 'flagged_files', ...DEFAULT_TEST_FILES])
    assert.ok(TEXT.includes(text), `the skill does not mention ${text}`);
  assert.match(/^description: "(.*)"$/m.exec(TEXT)?.[1] ?? '', /flagged/);
});
