// The day-to-day skill test (design D4): no setup sections and no setup skill name, the working content
// an agent needs while it uses an installed handler, and the untrusted-checkout warning. It reads the
// checked-in SKILL.md, so a setup section that creeps back or a lost failure notice fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-hooked-rules', 'SKILL.md');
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

test('the skill has the Check section with its check commands', () => {
  assert.ok(hasHeading('Check'), 'missing the "## Check" section');
  assert.ok(TEXT.includes('node .agents/harness/hooked-rules/cli.mjs check'), 'the Check section has no command');
});

test('the skill keeps what an agent meets at work', () => {
  for (const text of ['A handler failure never blocks the host', 'pointers --check']) {
    assert.ok(TEXT.includes(text), `the skill no longer contains ${text}`);
  }
});
