// The result of a Codex shell call: its hooks carry no exit code, but the transcript the payload names
// holds the call's `CommandExecution` item. The format is Codex's own, so every surprise is "unknown".
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { isRegularFile } from '../../../../telemetry/api/lib/telemetry.mts';

const WINDOW = 4 * 1024 * 1024; // the record of the call that just ended is at the end

function tail(file: string): string {
  const size = statSync(file).size;
  const buffer = Buffer.alloc(Math.min(size, WINDOW));
  const handle = openSync(file, 'r');
  try {
    const read = readSync(handle, buffer, 0, buffer.length, size - buffer.length);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(handle);
  }
}

// The exit code this line records for the call, or undefined.
function exitCodeOf(line: string, callId: string): number | undefined {
  let record: any;
  try {
    record = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (record?.type !== 'event_msg' || record.payload?.type !== 'item_completed') return undefined;
  const item = record.payload.item;
  if (item?.type !== 'CommandExecution' || item.id !== callId) return undefined;
  return Number.isInteger(item.exit_code) ? item.exit_code : undefined;
}

export function commandExitCode(transcript: unknown, callId: unknown): number | undefined {
  if (typeof transcript !== 'string' || typeof callId !== 'string' || !callId) return undefined;
  try {
    if (!isRegularFile(transcript)) return undefined;
    const lines = tail(transcript).split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i] as string;
      const code = line.includes(callId) ? exitCodeOf(line, callId) : undefined;
      if (code !== undefined) return code;
    }
  } catch {}
  return undefined;
}
