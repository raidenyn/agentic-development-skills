// The SARIF 2.1.0 document of a scan.
import assert from 'node:assert/strict';
import test from 'node:test';

import { toSarif } from './sarif.mts';

const rules = { 'hidden-character': 'A hidden character', 'pipe-to-shell': 'A pipe' };

test('the document names the tool, its rules and each finding', () => {
  const finding = {
    level: 'error' as const,
    rule: 'hidden-character',
    path: 'a dir/demo/SKILL.md',
    line: 3,
    message: 'hidden character U+200B',
  };
  const sarif = toSarif([finding], rules) as any;
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.$schema, 'https://json.schemastore.org/sarif-2.1.0.json');
  assert.equal(sarif.runs.length, 1);
  assert.equal(sarif.runs[0].tool.driver.name, 'skill-authoring');
  assert.deepEqual(sarif.runs[0].tool.driver.rules, [
    { id: 'hidden-character', shortDescription: { text: 'A hidden character' } },
    { id: 'pipe-to-shell', shortDescription: { text: 'A pipe' } },
  ]);
  assert.deepEqual(sarif.runs[0].results, [
    {
      ruleId: 'hidden-character',
      level: 'error',
      message: { text: 'hidden character U+200B' },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: 'a%20dir/demo/SKILL.md' },
            region: { startLine: 3 },
          },
        },
      ],
    },
  ]);
});

test('no finding gives no result', () => {
  assert.deepEqual((toSarif([], rules) as any).runs[0].results, []);
});
