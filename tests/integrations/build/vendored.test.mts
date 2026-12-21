// The installed copies under .agents/harness must match the skill assets byte for byte.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TOOLS = [
  ['commits', 'agent-harness-commits'],
  ['hook-runtime', 'agent-harness-hook-runtime'],
  ['hooked-rules', 'agent-harness-hooked-rules'],
  ['instruction-files', 'agent-harness-instruction-files'],
  ['verify-gate', 'agent-harness-verify-gate'],
] as const;

async function walk(dir: string, base: string = dir): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) for (const [k, v] of await walk(full, base)) out.set(k, v);
    else out.set(full.slice(base.length + 1), await readFile(full));
  }
  return out;
}

for (const [tool, skill] of TOOLS) {
  test(`.agents/harness/${tool} equals the skill's copy byte for byte`, async () => {
    const source = await walk(join(root, 'modules', tool, 'skills', skill, 'assets', tool));
    let copy: Map<string, Buffer>;
    try {
      copy = await walk(join(root, '.agents', 'harness', tool));
    } catch {
      assert.fail(`.agents/harness/${tool} is missing: run update`);
    }
    assert.deepEqual([...copy.keys()].sort(), [...source.keys()].sort(), 'file lists differ: run update');
    for (const [rel, bytes] of source) {
      assert.ok(bytes.equals(copy.get(rel)!), `${rel} differs: run update`);
    }
  });
}
