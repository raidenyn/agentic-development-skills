// Isolated home, loaded with `--import` by every test command. A test must never read a
// developer's telemetry settings or write their home. Package manager caches stay where they
// were, so a download is not repeated on every run. The first process to load this creates the
// folder; a worker or child that inherits the marker does nothing.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const MARKER = 'AGENT_HARNESS_TEST_HOME';

/** Keeps a cache folder that was already set, or points it at the original home. */
function keepCache(name: 'XDG_CACHE_HOME' | 'XDG_DATA_HOME', home: string, fallback: string): void {
  if (!process.env[name]) process.env[name] = join(home, fallback);
}

if (!process.env[MARKER]) {
  const original = process.env.HOME ?? homedir();
  keepCache('XDG_CACHE_HOME', original, '.cache');
  keepCache('XDG_DATA_HOME', original, '.local/share');
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'agent-harness-home-'));
  process.env[MARKER] = dir;
  process.env.HOME = dir;
  delete process.env.CLAUDE_CONFIG_DIR;
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}
