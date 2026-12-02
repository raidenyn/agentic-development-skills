// Generated from src/hook-runtime/lib/send-start.mts by scripts/build.mts. Do not edit.
// Starts the detached Claude Code sender after the hook's result was handed to the host (design
// D3a): one process per dispatch that reported something, bounded by the report's deadline. The
// settings address is read here but never written on the command line; the sender reads it again.
import { spawn } from 'node:child_process';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeFolder, readEndpoint } from './telemetry.mjs';

// The sender entry sits next to `claude.mjs`: `lib/send-start.mjs` looks up `../send.mjs`; from
// source the same rule finds `../send.mts`. The extension follows the running module.
function senderPath() {
  const here = fileURLToPath(import.meta.url);
  return join(dirname(here), '..', `send${extname(here)}`);
}

/** Spawns one detached sender when reports remain, their deadline is open and an address is set. */
export function startSender(reports, opts = {}) {
  try {
    if (!reports?.length) return;
    const now = (opts.now ?? Date.now)();
    const deadlineAt = Math.min(...reports.map((r) => r.deadlineAt));
    if (!(deadlineAt > now)) return;
    const home = opts.home ?? homeFolder();
    if (readEndpoint(home) === null) return;
    const records = reports.flatMap((r) => r.records);
    const child = (opts.spawn ?? spawn)(process.execPath, [senderPath(), JSON.stringify({ records, deadlineAt })], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {}
}
