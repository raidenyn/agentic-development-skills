// The day-to-day skill: no setup sections and no setup skill name, the working content an agent needs
// while it uses the installed tool, and the untrusted-checkout warning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-superspec-guards', 'SKILL.md');
const TEXT = readFileSync(SKILL, 'utf8');
const PROSE = TEXT.replace(/\s+/g, ' ');

test('the description says when to use the skill', () => {
  assert.match(TEXT, /^description: "Use when/m);
});

test('the skill holds no setup section and names no setup skill', () => {
  assert.doesNotMatch(TEXT, /^## (Onboard|Update|Remove)/m);
  assert.ok(!TEXT.includes('harness-setup'), 'a day-to-day skill must not name harness-setup');
});

test('the skill says that setup and updates come from the onboarding module', () => {
  assert.ok(PROSE.includes('Setting up, updating or removing the tool belongs to the onboarding module'));
});

test('the skill warns to read the harness settings and tools of an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find(
    (paragraph) => paragraph.includes('Before starting an agent in') && paragraph.includes('.agents/harness.json'),
  );
  assert.ok(warning, 'no paragraph warns before starting an agent in a clone you do not trust');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});

test('the skill holds the commands, both stops and the guard', () => {
  for (const text of [
    'node .agents/harness/superspec-guards/cli.mjs check',
    'superspec-finalize-pending',
    'node .agents/harness/superspec-guards/cli.mjs scenarios',
    'superspec-scenario-unchanged',
    'references/scenario-reminder.md',
    'writable-child',
  ])
    assert.ok(PROSE.includes(text), `the skill lacks ${text}`);
});
