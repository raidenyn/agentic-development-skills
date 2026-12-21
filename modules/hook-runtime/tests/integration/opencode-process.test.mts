// Dispose must wait for a running handler's process group before releasing its gate lock.
// Integration only: the handler spawns `sh` and the supervisor kills a real process group.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { installTool } from '../../api/lib/install.mts';
import { createOpencodePlugin } from '../../src/hook-runtime/lib/opencode-adapter.mts';
import { fakeOpencodeCtx } from '../../../../tests/support/opencode.mts';
import { HANG_GUARD_MS, until, guardDeadlines } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import { withStretchedTimers, stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the 2 s repo-root lookup.
stretchChildTimeouts();

const ROOT = 'ses_dedff3bd3ffe5JNm4SZRSafWUU';
const turn = (emit: any, sid: string): void => {
  emit('session.execution.started', sid);
  emit('session.execution.succeeded', sid);
};
function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    return (err as any).code === 'EPERM';
  }
}
async function installHandler(dir: string, source: string, name = 'test-handler'): Promise<void> {
  const src = join(dir, '.git', `src-${name}`);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name, version: '0.1.0', handler: true }));
  writeFileSync(join(src, 'handler.mjs'), source);
  assert.equal(installTool({ sourceDir: src, repoRoot: dir }).code, 0);
  guardDeadlines(dir);
}

test("dispose during an active run releases the gate lock only after the run's process group is gone", async () => {
  const r = await tempRepo();
  try {
    const gate = join(r.dir, '.git', 'test-gate');
    await installHandler(
      r.dir,
      "export default { name: 'gated', events: ['turn.end'], timeouts: { 'turn.end': 30000 },\n" +
        `  async handle(e, c) { const lock = await c.lock.acquire(${JSON.stringify(gate)});\n` +
        "    await c.spawn(['sh', '-c', 'sleep 30; true']); await lock?.release(); return null; } };\n",
    );
    const f = fakeOpencodeCtx(r.dir, { sessions: { [ROOT]: { id: ROOT } } });
    const dispose = await withStretchedTimers(() => createOpencodePlugin().setup(f.ctx));
    turn(f.emit, ROOT);
    const lockBody = (): any => {
      if (!existsSync(gate)) return null;
      const files = readdirSync(gate)
        .filter((fl) => /^gate\.lock\.\d+$/.test(fl))
        .sort();
      return files.length ? JSON.parse(readFileSync(join(gate, files.at(-1)!), 'utf8')) : null;
    };
    await until(() => lockBody()?.pgids?.length >= 1, HANG_GUARD_MS, 'the run holds the lock with a group');
    const [pgid] = lockBody().pgids;
    assert.equal(groupAlive(pgid), true);
    await dispose();
    await until(() => lockBody()?.released === true, HANG_GUARD_MS, 'the lock to be released');
    assert.equal(groupAlive(pgid), false, 'the group is gone before the lock is released');
  } finally {
    await r.cleanup();
  }
});
