// Isolated home, loaded with `--import` by every test command. A test must never read a
// developer's telemetry settings or write their home. Package manager caches stay where they were,
// including the cacheDir/storeDir pnpm reads from XDG_CONFIG_HOME, so a download is not repeated on
// every run. Git reads no user or system config, so a developer's `core.hooksPath` cannot run in a
// fixture commit. The first process to load this creates the folder; a worker or child that inherits
// the marker does nothing.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const MARKER = 'AGENT_HARNESS_TEST_HOME';

/** Keeps an XDG folder that was already set, or points it at the original home. */
function keepXdg(name: 'XDG_CACHE_HOME' | 'XDG_CONFIG_HOME' | 'XDG_DATA_HOME', home: string, fallback: string): void {
  if (!process.env[name]) process.env[name] = join(home, fallback);
}

if (!process.env[MARKER]) {
  const original = process.env.HOME ?? homedir();
  keepXdg('XDG_CACHE_HOME', original, '.cache');
  keepXdg('XDG_CONFIG_HOME', original, '.config');
  keepXdg('XDG_DATA_HOME', original, '.local/share');
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'agent-harness-home-'));
  process.env[MARKER] = dir;
  process.env.HOME = dir;
  process.env.USERPROFILE = dir; // `os.homedir()` on Windows
  // A fixture commit must not run the developer's hooks: no user or system Git configuration.
  process.env.GIT_CONFIG_GLOBAL = join(dir, '.gitconfig');
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.CLAUDE_CONFIG_DIR;
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}

// The hook runtime's test send budget (design D3), set for every integration test and inherited by
// every hook a test spawns: a loaded machine's slow send still posts within a test's wait, and a hook
// that waits out the window still ends below the 30 s hang guard. Unit tests delete it again after
// they load this file, so they keep the real 1 s and 900 ms windows.
process.env.AGENT_HARNESS_SEND_BUDGET_MS = '20000';
