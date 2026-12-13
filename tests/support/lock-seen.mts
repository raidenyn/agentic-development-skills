// A test-only preload for a spawned hook that has to wait for a lock the test holds: it writes a
// marker once the hook has read that lock file, so the test releases the lock only after the waiter
// saw it held. Nothing else shows that wait from outside the hook.
import { createRequire, syncBuiltinESMExports } from 'node:module';

const LOCK = 'AGENT_HARNESS_TEST_LOCK_FILE';
const SEEN = 'AGENT_HARNESS_TEST_LOCK_SEEN';

/** `env` plus the preload: `marker` appears after the program has read `lockFile`. */
export const lockSeenEnv = (env: Record<string, string>, lockFile: string, marker: string): Record<string, string> => ({
  ...env,
  NODE_OPTIONS: [env.NODE_OPTIONS, `--import=${import.meta.url}`].filter(Boolean).join(' '),
  [LOCK]: lockFile,
  [SEEN]: marker,
});

function watch(lockFile: string, marker: string): void {
  const fs = createRequire(import.meta.url)('node:fs') as typeof import('node:fs');
  const read = fs.readFileSync;
  fs.readFileSync = new Proxy(read, {
    apply(call, self, args) {
      const result = Reflect.apply(call, self, args);
      // Deferred: the lock is judged held in the same synchronous block as this read.
      if (args[0] === lockFile) setImmediate(() => fs.writeFileSync(marker, ''));
      return result;
    },
  });
  syncBuiltinESMExports();
}

if (process.env[LOCK]) watch(process.env[LOCK], process.env[SEEN] as string);
