// The skill template and the function that fills it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { asciiJson, checkNewDescription, renderTemplate, TEMPLATE, yamlName } from './template.mts';

test('the template keeps its frontmatter and sections', () => {
  assert.ok(TEMPLATE.startsWith('---\nname: {{name}}\ndescription: {{description}}\n---\n\n# {{name}}\n'));
  for (const section of ['## When to use', '## Procedure', '## Output']) assert.ok(TEMPLATE.includes(section));
});

test('asciiJson escapes every unit from 0x7f up', () => {
  assert.equal(asciiJson(JSON.stringify('a — b\u007f')), '"a \\u2014 b\\u007f"');
});

test('a plain name stays unquoted', () => {
  assert.equal(yamlName('demo'), 'demo');
  assert.equal(yamlName('yes-tools'), 'yes-tools');
});

test('a name YAML would not read as a string is double-quoted', () => {
  for (const name of ['3d-tools', '1e3', 'y', 'n', 'yes', 'no', 'on', 'off', 'true', 'false', 'null']) {
    assert.equal(yamlName(name), `"${name}"`);
  }
});

test('renderTemplate fills both placeholders, the description as ASCII JSON', () => {
  const text = renderTemplate('demo', 'Use when testing — it lists.');
  assert.ok(text.startsWith('---\nname: demo\ndescription: "Use when testing \\u2014 it lists."\n---\n\n# demo\n'));
  assert.ok(!text.includes('{{'));
});

test('renderTemplate quotes a name in the frontmatter only', () => {
  const text = renderTemplate('3d-tools', 'Use when x');
  assert.ok(text.startsWith('---\nname: "3d-tools"\ndescription: "Use when x"\n---\n\n# 3d-tools\n'));
});

test('renderTemplate writes dollar signs as they were given', () => {
  for (const description of ['Use when debugging $$ in shell', 'Use when $& x', "Use when $' x", 'Use when $` x']) {
    assert.ok(renderTemplate('demo', description).includes(`description: ${JSON.stringify(description)}\n`));
  }
  assert.ok(renderTemplate('demo', 'Use when {{name}} x').includes('description: "Use when {{name}} x"'));
});

test('checkNewDescription has one combined message', () => {
  const message = "description must be at most 1024 characters with no '<' or '>'";
  const errors: string[] = [];
  checkNewDescription('Use when x', errors);
  checkNewDescription('a'.repeat(1024), errors);
  assert.deepEqual(errors, []);
  checkNewDescription('Use when <x>', errors);
  checkNewDescription('é'.repeat(1025), errors);
  assert.deepEqual(errors, [message, message]);
});
