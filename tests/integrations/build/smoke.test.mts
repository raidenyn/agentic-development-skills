// The build output is exercised end to end: every emitted .mjs imports, and the three installed
// tools answer one real Claude Code event.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installTool } from '../../../modules/hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../support/assets.mts';
import { claudePayload } from '../../support/claude-payloads.mts';
import { runNode } from '../../support/process.mts';
import { tempRepo } from '../../support/temp.mts';
import { slowClockEnv } from '../../support/test-clock.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

// The detached sender runs on import and exits the process, which would end this file before its
// tests, so it is imported in a child. The worker entry runs only inside a worker.
const RUNS_ON_IMPORT = ['send.mjs', 'worker-entry.mjs'];

/** Every dist/skills/<skill>/assets/<tool>/ folder the build wrote, listed from dist/skills/ itself. */
function builtToolDirs(): string[] {
  const dirsOf = (dir: string): string[] =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => join(dir, entry.name))
      : [];
  return dirsOf(join(root, 'dist', 'skills')).flatMap((skill) => dirsOf(join(skill, 'assets')));
}

test('every shipped .mjs is an importable module', async () => {
  const toolDirs = builtToolDirs();
  assert.ok(toolDirs.length > 0, 'no dist/skills/*/assets/*/ folder: run pnpm run build');
  assert.ok(toolDirs.map((dir) => basename(dir)).includes('conductor'), toolDirs.join(', '));
  const shipped = [...toolDirs.flatMap(filesUnder), ...filesUnder(join(root, '.agents', 'harness'))];
  for (const path of shipped.filter((p) => p.endsWith('.mjs') && !RUNS_ON_IMPORT.includes(basename(p)))) {
    await import(pathToFileURL(path).href);
  }
  for (const path of shipped.filter((p) => basename(p) === 'send.mjs')) {
    const out = await runNode(path, []);
    assert.equal(out.code, 0, `${path}: ${out.stderr}`);
  }
});

test('the three installed tools answer one Claude Code event', async () => {
  const r = await tempRepo();
  try {
    for (const sourceDir of [ASSETS.hookRuntime, ASSETS.verifyGate, ASSETS.hookedRules]) {
      const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
      assert.equal(res.code, 0, res.messages.join('\n'));
    }
    const cli = join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs');
    const out = await runNode(cli, [], {
      cwd: r.dir,
      input: JSON.stringify(claudePayload('Stop', r.dir)),
      env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
    });
    assert.equal(out.code, 0, out.stderr);
  } finally {
    await r.cleanup();
  }
});
