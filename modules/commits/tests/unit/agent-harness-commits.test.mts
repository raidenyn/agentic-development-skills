// The skill's content test (design D11, spec "Commits tool commands and skill"): the sections an agent
// needs, the untrusted-checkout warning, the frontmatter a skill loader reads and the three lint inputs
// the Onboard procedure wires up. It reads the checked-in SKILL.md, so a renamed section, a description
// that stops triggering or a warning that loses a path fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-commits', 'SKILL.md');
const TEXT = readFileSync(SKILL, 'utf8');
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/.exec(TEXT)?.[1] ?? '';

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
  assert.ok(TEXT.includes('node .agents/harness/commits/cli.mjs check'), 'the Check section has no command');
});

test('the frontmatter names the skill and starts the description with its trigger', () => {
  assert.match(FRONTMATTER, /^name: agent-harness-commits$/m, 'the frontmatter name is not the folder name');
  assert.match(FRONTMATTER, /^description: "?Use when /m, 'the description does not start with "Use when"');
});

test('the skill warns to read the harness settings and tools of an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find((paragraph) => paragraph.includes('untrusted'));
  assert.ok(warning, 'no paragraph warns about an untrusted checkout');
  assert.ok(warning.includes('.agents/harness.json'), 'the warning does not name .agents/harness.json');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});

test('the skill shows each lint input', () => {
  for (const command of ['lint --file', 'lint --title', 'lint --range']) {
    assert.ok(TEXT.includes(command), `the skill does not show ${command}`);
  }
});

test('the skill says how the shipped rule commit-types is delivered', () => {
  const skill = readFileSync(
    join(import.meta.dirname, '..', '..', 'skills', 'agent-harness-commits', 'SKILL.md'),
    'utf8',
  );
  const prose = skill.replace(/\s+/g, ' ');
  for (const text of ['commit-types', 'rule engine', '`rules` of the `rule-engine` settings']) {
    assert.ok(prose.includes(text), `the skill lacks ${text}`);
  }
});
