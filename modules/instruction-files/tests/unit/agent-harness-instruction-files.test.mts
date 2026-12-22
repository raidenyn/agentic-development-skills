// The skill's content test (design D10): the sections an agent needs, the untrusted-checkout warning and
// the two paths that warning must name. It reads the checked-in SKILL.md, so a renamed section or a
// warning that loses a path fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-instruction-files', 'SKILL.md');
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

test('the skill has the Config, Lint output and Check sections', () => {
  for (const title of ['Config', 'Lint output', 'Check']) {
    assert.ok(hasHeading(title), `missing the "## ${title}" section`);
  }
  assert.ok(TEXT.includes('node .agents/harness/instruction-files/cli.mjs check'), 'the Check section has no command');
});

test('the skill warns to read the harness settings and tools of an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find((paragraph) => paragraph.includes('untrusted'));
  assert.ok(warning, 'no paragraph warns about an untrusted checkout');
  assert.ok(warning.includes('.agents/harness.json'), 'the warning does not name .agents/harness.json');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});
