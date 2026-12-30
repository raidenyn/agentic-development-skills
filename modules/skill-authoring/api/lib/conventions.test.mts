// The convention checks, with the messages `node scripts/skills.mts validate` prints, copied unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkLicense,
  checkDescription,
  checkFrontmatter,
  checkMetadata,
  checkName,
  MAX_SKILL_LINES,
  NAME_RE,
  RESERVED_NAMES,
  RESERVED_PREFIXES,
  SPEC_KEYS,
} from './conventions.mts';
import type { Report } from './conventions.types.mts';

const W = 'skills/demo/SKILL.md';
const show = (value: unknown): string => (value === undefined ? 'None' : JSON.stringify(value));

function nameErrors(name: unknown): string[] {
  const errors: string[] = [];
  checkName(name, W, errors);
  return errors;
}

function descriptionErrors(desc: unknown): string[] {
  const errors: string[] = [];
  checkDescription(desc, W, errors);
  return errors;
}

function frontmatter(fm: Record<string, unknown>, dir = 'demo', text = '---\n---\n'): Report {
  const report: Report = { errors: [], warnings: [] };
  checkFrontmatter(fm, dir, W, text, report, show);
  return report;
}

test('the constants keep their values', () => {
  assert.equal(MAX_SKILL_LINES, 500);
  assert.deepEqual([...SPEC_KEYS], ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
  assert.deepEqual(RESERVED_PREFIXES, ['claude-', 'anthropic-', 'anthropics-', 'cc-plugin-']);
  assert.deepEqual([...RESERVED_NAMES], ['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);
  assert.ok(NAME_RE.test('demo-skill'));
  assert.ok(NAME_RE.test('demo\n'));
});

test('a name is required', () => {
  assert.deepEqual(nameErrors(undefined), [`${W}: name is required`]);
  assert.deepEqual(nameErrors(''), [`${W}: name is required`]);
  assert.deepEqual(nameErrors(3), [`${W}: name is required`]);
});

test('a name longer than 64 code points', () => {
  assert.deepEqual(nameErrors('a'.repeat(64)), []);
  const long = 'a'.repeat(65);
  assert.deepEqual(nameErrors(long), [`${W}: name '${long}' is longer than 64 characters`]);
});

test('a name with bad characters', () => {
  assert.deepEqual(nameErrors('Demo_x'), [
    `${W}: name 'Demo_x' must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen`,
  ]);
});

test('a reserved prefix and a reserved name', () => {
  assert.deepEqual(nameErrors('claude-helper'), [`${W}: name 'claude-helper' is reserved by Claude Code for plugins`]);
  assert.deepEqual(nameErrors('anthropic'), [`${W}: name 'anthropic' is reserved by Claude Code for plugins`]);
});

test('a description is required', () => {
  assert.deepEqual(descriptionErrors(undefined), [`${W}: description is required`]);
  assert.deepEqual(descriptionErrors('  '), [`${W}: description is required`]);
});

test('a description longer than 1024 code points', () => {
  const desc = `Use when ${'é'.repeat(1016)}`;
  assert.deepEqual(descriptionErrors(desc), [`${W}: description is 1025 characters (max 1024)`]);
});

test('a description with angle brackets, and one not starting with Use when', () => {
  assert.deepEqual(descriptionErrors('Use when <x>'), [`${W}: description must not contain '<' or '>'`]);
  assert.deepEqual(descriptionErrors('Runs things.'), [`${W}: description must start with "Use when"`]);
});

test('metadata must be a map of strings', () => {
  const errors: string[] = [];
  checkMetadata({ a: 'b' }, W, errors);
  checkMetadata(undefined, W, errors);
  checkMetadata(null, W, errors);
  assert.deepEqual(errors, []);
  checkMetadata({ a: 1 }, W, errors);
  checkMetadata(['a'], W, errors);
  assert.deepEqual(errors, [
    `${W}: metadata must be a map of string values (quote numbers)`,
    `${W}: metadata must be a map of string values (quote numbers)`,
  ]);
});

test('a name must match its directory, shown by the caller', () => {
  assert.deepEqual(frontmatter({ name: 'other', description: 'Use when x' }), {
    errors: [`${W}: name '"other"' must match its directory 'demo'`],
    warnings: [],
  });
  assert.deepEqual(frontmatter({ description: 'Use when x' }).errors, [
    `${W}: name is required`,
    `${W}: name 'None' must match its directory 'demo'`,
  ]);
});

test('non-spec keys warn, sorted and shown by the caller', () => {
  assert.deepEqual(frontmatter({ name: 'demo', description: 'Use when x', zeta: 'z', alpha: 'a' }), {
    errors: [],
    warnings: [
      `${W}: non-spec keys ["alpha","zeta"] work in Claude Code but are rejected by claude.ai and the Skills API`,
    ],
  });
});

test('a long SKILL.md warns', () => {
  const fm = { name: 'demo', description: 'Use when x' };
  assert.deepEqual(frontmatter(fm, 'demo', 'x\n'.repeat(499)).warnings, []);
  assert.deepEqual(frontmatter(fm, 'demo', 'x\n'.repeat(500)).warnings, [
    `${W}: 501 lines; consider moving detail into references/ (guideline is under 500)`,
  ]);
});

test('a clean frontmatter has no finding', () => {
  const fm = { name: 'demo', description: 'Use when x', license: 'MIT', metadata: { owner: 'me' } };
  assert.deepEqual(frontmatter(fm), { errors: [], warnings: [] });
});

test('checkLicense reports a missing, blank or non-string licence', () => {
  for (const license of [undefined, null, '', '  ', { a: 'b' }]) {
    const out: string[] = [];
    checkLicense(license, 'x/SKILL.md', out);
    assert.deepEqual(out, ['x/SKILL.md: no license; name one, for example license: MIT']);
  }
  const out: string[] = [];
  checkLicense('MIT', 'x/SKILL.md', out);
  assert.deepEqual(out, []);
});
