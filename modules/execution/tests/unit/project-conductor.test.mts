// The skill's content test: the conductor's commands name the built tool by the skill's installed folder,
// never by the source tree, which holds no built tool. It reads the checked-in skill files.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const SKILL_DIR = join(import.meta.dirname, '..', '..', 'skills', 'project-conductor');

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

const FILES = new Map(filesUnder(SKILL_DIR).map((path) => [relative(SKILL_DIR, path), readFileSync(path, 'utf8')]));

test('no file of the skill names the source-tree path of the built tool', () => {
  for (const [file, text] of FILES) {
    assert.ok(!text.includes('modules/execution/skills/project-conductor/assets'), file);
  }
});

test('every reference command names the tool as <skill>/assets/conductor/cli.mjs', () => {
  for (const [file, text] of FILES) {
    if (!file.startsWith('references/')) continue;
    for (const match of text.matchAll(/(\S*)assets\/conductor\/cli\.mjs/g)) {
      assert.match(match[0], /(^|[`(])<skill>\/assets\/conductor\/cli\.mjs$/, `${file}: ${match[0]}`);
    }
  }
});

test('no file names the skill by its source folder, and onboarding names the built folder of a checkout', () => {
  for (const [file, text] of FILES) {
    assert.ok(!text.includes('modules/execution/skills/project-conductor'), file);
  }
  assert.ok(FILES.get('references/onboarding-github.md')?.includes('dist/skills/project-conductor'));
});
