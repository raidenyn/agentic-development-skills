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

test('the skill has the Onboard, Update, Remove, Config and Lint output sections', () => {
  for (const title of ['Onboard', 'Update', 'Remove', 'Config', 'Lint output']) {
    assert.ok(hasHeading(title), `missing the "## ${title}" section`);
  }
});

test('the skill warns to read the harness settings and tools of an untrusted checkout', () => {
  const warning = TEXT.split(/\n\s*\n/).find((paragraph) => paragraph.includes('untrusted'));
  assert.ok(warning, 'no paragraph warns about an untrusted checkout');
  assert.ok(warning.includes('.agents/harness.json'), 'the warning does not name .agents/harness.json');
  assert.ok(warning.includes('.agents/harness/'), 'the warning does not name .agents/harness/');
});
