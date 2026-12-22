// Runs Biome with this repository's biome.json: formatting Markdown leaves frontmatter and fenced
// examples alone, and the files whose exact layout something reads are not processed at all.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { runNode } from '../../support/process.mts';
import type { RunResult } from '../../support/process.mts';
import { tempDir } from '../../support/temp.mts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const BIOME_BIN = join(ROOT, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');

const biome = (cwd: string, ...args: string[]): Promise<RunResult> => runNode(BIOME_BIN, args, { cwd });

// biome.json without its `vcs` block, which needs a git repository.
function configWithoutVcs(): string {
  const { vcs: _vcs, ...config } = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
  return JSON.stringify(config);
}

/** Formats one Markdown file as `pnpm run format` does and returns its new text. */
async function formatted(text: string): Promise<string> {
  const t = await tempDir({ files: { 'biome.json': configWithoutVcs(), 'x.md': text } });
  try {
    const before = await biome(t.dir, 'check', '--error-on-warnings', 'x.md');
    assert.equal(before.code, 1, 'the lint reports the layout before formatting');
    const write = await biome(t.dir, 'format', '--write', 'x.md');
    assert.equal(write.code, 0, write.stderr);
    const after = await biome(t.dir, 'check', '--error-on-warnings', 'x.md');
    assert.equal(after.code, 0, after.stdout + after.stderr);
    return await readFile(join(t.dir, 'x.md'), 'utf8');
  } finally {
    await t.cleanup();
  }
}

const FRONTMATTER = '---\ngates: ["a*b*c_d"]\n---\n';
const EXAMPLE = '---\ntrigger: always_on\n---\n';
const TABLE = '| name | value |\n|--|--|\n| a long name | x |\n';

test('formatting aligns a table and leaves frontmatter and a fenced example unchanged', async () => {
  const text = await formatted(`${FRONTMATTER}\n# Title\n\n\`\`\`markdown\n${EXAMPLE}\`\`\`\n\n${TABLE}`);
  assert.ok(text.startsWith(FRONTMATTER), text);
  assert.ok(text.includes(`\`\`\`markdown\n${EXAMPLE}\`\`\`\n`), text);
  assert.ok(!text.includes(TABLE), text);
  assert.match(text, /^\| a long name \| x {5}\|$/m);
});

// The boundary of the promise: an indented fence may lose its indentation, but its example is not
// read as Markdown, where `trigger: always_on` above `---` would become a `##` heading.
test('an example in an indented fence keeps its lines, whatever its indentation', async () => {
  const indented = `\`\`\`markdown\n${EXAMPLE}\`\`\`\n`.replace(/^(?=.)/gm, '  ');
  const text = await formatted(`# Title\n\n${indented}\n${TABLE}`);
  assert.match(text, /^ *---\n *trigger: always_on\n *---$/m);
  assert.ok(!text.includes('##'), text);
});

test('Biome processes no file whose exact layout something reads', async () => {
  const templates = 'modules/execution/skills/project-conductor/templates';
  const template = readdirSync(join(ROOT, templates)).find((name) => name.endsWith('.md'));
  assert.ok(template, 'the conductor has Markdown templates');
  for (const file of ['AGENTS.md', 'contracts/harness-events/contract.json', `${templates}/${template}`]) {
    const out = await biome(ROOT, 'check', file);
    assert.notEqual(out.code, 0, file);
    assert.match(out.stdout + out.stderr, /No files were processed/, file);
  }
});
