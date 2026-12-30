// The day-to-day skill test (design D4): no setup sections and no setup skill name, the working content
// an agent needs while it uses an installed runtime, and the untrusted-checkout warning. It reads the
// checked-in SKILL.md, so a setup section that creeps back or a lost notice fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-hook-runtime', 'SKILL.md');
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

test('the description names no setup trigger', () => {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(TEXT)?.[1] ?? '';
  assert.doesNotMatch(frontmatter, /wiring agent hooks|installing|updating or removing|onboarding/);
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
  assert.ok(TEXT.includes('node .agents/harness/hook-runtime/cli.mjs check'), 'the Check section has no command');
});

test('the skill keeps what an agent meets at work', () => {
  for (const text of ['was not loaded', 'failed on <event>', 'AGENT_HARNESS_SEND_BUDGET_MS']) {
    assert.ok(TEXT.includes(text), `the skill no longer contains ${text}`);
  }
});

test('the skill explains when Codex skips a hook', () => {
  assert.ok(hasHeading('Trust on Codex'), 'missing the "## Trust on Codex" section');
  const section = TEXT.split('## Trust on Codex')[1]?.split('\n## ')[0] ?? '';
  for (const text of ['/hooks', '.codex/hooks.json', 'hash', 'untrusted', 'worktree']) {
    assert.ok(section.includes(text), `the trust section does not mention ${text}`);
  }
});
