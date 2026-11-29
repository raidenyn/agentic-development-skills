// Fixture: posts the error message of a git spawn, which the unit preload must block.
import { execFileSync } from 'node:child_process';
import { parentPort } from 'node:worker_threads';

try {
  execFileSync('git', ['status']);
  parentPort?.postMessage('did not throw');
} catch (err) {
  parentPort?.postMessage(err instanceof Error ? err.message : String(err));
}
