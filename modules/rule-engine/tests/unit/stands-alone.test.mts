// The engine stands alone: no file of its own names a plug-in's guard or a shipped rule. The words are
// built from parts so that this file does not match itself.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const MODULE = join(import.meta.dirname, '..', '..');

const WORDS = [
  ['con', 'ductor'],
  ['super', 'spec'],
  ['head-', 'review'],
  ['fin', 'alize'],
  ['writ', 'able'],
  ['commit-', 'types'],
  ['harness-', 'read-only'],
  ['push-', 'verified'],
  ['search-', 'first'],
].map((parts) => parts.join(''));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

test('no file of the engine names a plug-in, its guard or a shipped rule', () => {
  const found: string[] = [];
  for (const path of ['src', 'api', 'tests'].flatMap((dir) => files(join(MODULE, dir)))) {
    const name = relative(MODULE, path);
    const text = readFileSync(path, 'utf8').toLowerCase();
    for (const word of WORDS) if (text.includes(word)) found.push(`${name}: ${word}`);
  }
  assert.deepEqual(found, []);
});
