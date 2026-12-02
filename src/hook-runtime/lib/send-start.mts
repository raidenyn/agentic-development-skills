// Starts the detached Claude Code sender after the hook's result was handed to the host (design
// D3a): one process per dispatch that reported something, bounded by the report's deadline. The
// settings address is read here but never written on the command line; the sender reads it again.
import { spawn } from 'node:child_process';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeFolder, readEndpoint } from '../../shared/lib/telemetry.mts';
import type { Report } from '../../shared/lib/handler.types.mts';

type SendOptions = {
  now?: () => number;
  spawn?: typeof spawn;
  home?: string;
};

// The detached argv is bounded too: reports come from an unbounded number of handler calls.
const MAX_SEND_RECORDS = 32;

// The sender entry sits next to `claude.mjs`: `lib/send-start.mjs` looks up `../send.mjs`; from
// source the same rule finds `../send.mts`. The extension follows the running module.
function senderPath(): string {
  const here = fileURLToPath(import.meta.url);
  return join(dirname(here), '..', `send${extname(here)}`);
}

/** Spawns one detached sender when reports remain, their deadline is open and an address is set. */
export function startSender(reports: Report[] | undefined, opts: SendOptions = {}): void {
  try {
    if (!reports?.length) return;
    const now = (opts.now ?? Date.now)();
    // One expired report must not lose the reports that are still live (design D3a).
    const live = reports.filter((r) => r.deadlineAt > now);
    if (!live.length) return;
    const deadlineAt = Math.min(...live.map((r) => r.deadlineAt));
    const home = opts.home ?? homeFolder();
    if (readEndpoint(home) === null) return;
    const records = live.flatMap((r) => r.records).slice(0, MAX_SEND_RECORDS);
    const child = (opts.spawn ?? spawn)(process.execPath, [senderPath(), JSON.stringify({ records, deadlineAt })], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {}
}
