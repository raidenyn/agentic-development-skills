// allowed-tools wildcards, metadata.capabilities and hidden text in decoded values.
import assert from 'node:assert/strict';
import test from 'node:test';

import { scanFrontmatter } from './scan-frontmatter.mts';

const rules = (data: Record<string, unknown>) => scanFrontmatter(data).findings.map((f) => f.rule);

test('a permission that allows everything is an error', () => {
  for (const value of ['*', 'Bash', 'Read Bash(*)', 'Read, Bash(:*)', 'PowerShell', 'Edit(**)']) {
    assert.deepEqual(rules({ 'allowed-tools': value }), ['wildcard-permission'], value);
  }
});

test('a narrow permission is accepted, also with spaces in its parentheses', () => {
  assert.deepEqual(rules({ 'allowed-tools': 'Read Bash(git status:*)' }), []);
});

test('capabilities are declared by a comma list', () => {
  const { declared, findings } = scanFrontmatter({ metadata: { capabilities: 'process, write' } });
  assert.deepEqual([...declared], ['process', 'write']);
  assert.deepEqual(findings, []);
});

test('an unknown capability is an error and the known one still counts', () => {
  const { declared, findings } = scanFrontmatter({ metadata: { capabilities: 'process,shell' } });
  assert.deepEqual([...declared], ['process']);
  assert.equal(findings[0]!.rule, 'invalid-capability');
  assert.match(findings[0]!.message, /shell/);
});

test('no metadata declares nothing', () => {
  assert.deepEqual([...scanFrontmatter({ name: 'a' }).declared], []);
});

test('a hidden character in a decoded value is an error that names the key', () => {
  const found = scanFrontmatter({ description: 'a\u202eb', metadata: { note: 'x\u200by' } }).findings;
  assert.deepEqual(
    found.map((f) => [f.rule, f.line]),
    [
      ['hidden-character', 1],
      ['hidden-character', 1],
    ],
  );
  assert.match(found[0]!.message, /U\+202E.*description/);
  assert.match(found[1]!.message, /U\+200B.*metadata\.note/);
});
