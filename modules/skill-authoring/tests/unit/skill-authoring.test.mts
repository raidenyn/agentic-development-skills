// The skill-authoring skill's text: it names its tool and commands and no path of this repository.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { RULES } from '../../src/skill-authoring/lib/scan.mts';

const SKILL = resolve(import.meta.dirname, '..', '..', 'skills', 'skill-authoring');
const files = readdirSync(SKILL, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const skillMd = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');

test('the skill names no modules/ or scripts/ path', () => {
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes('modules/'), `${file} names modules/`);
    assert.ok(!text.includes('scripts/'), `${file} names scripts/`);
  }
});

test('SKILL.md names its tool and both commands', () => {
  assert.ok(skillMd.includes('assets/skill-authoring/cli.mjs'));
  assert.match(skillMd, /cli\.mjs new /);
  assert.match(skillMd, /cli\.mjs check /);
});

test('the description starts with Use when', () => {
  assert.match(skillMd, /^---\nname: skill-authoring\ndescription: "?Use when /);
});

test('every scan rule is explained in the skill', () => {
  const text = files.map((file) => readFileSync(file, 'utf8')).join('\n');
  for (const rule of Object.keys(RULES)) assert.ok(text.includes(`\`${rule}\``), `${rule} is not explained`);
});

test('SKILL.md names the scan and its SARIF output, and the description names security', () => {
  assert.match(skillMd, /cli\.mjs scan /);
  assert.match(skillMd, /--sarif /);
  assert.match(skillMd, /^description: .*security risks/m);
});
