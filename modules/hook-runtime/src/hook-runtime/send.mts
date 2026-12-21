// The detached sender (design D3a): posts one dispatch's handler reports and exits by their
// deadline. It reads the settings itself, so the address never reaches a command line, and every
// failure is silent: the hook has already delivered its result.
import { homeFolder, postRecords, readEndpoint } from '../../../telemetry/api/lib/telemetry.mts';
import type { HarnessEventRecord } from '../../../telemetry/api/lib/telemetry.types.mts';

type Payload = { records?: HarnessEventRecord[]; deadlineAt?: number };

/** The payload `send-start` wrote as argv[2], or null when it is not usable. */
function payload(): Payload | null {
  try {
    const value: unknown = JSON.parse(process.argv[2] ?? '');
    return value !== null && typeof value === 'object' ? (value as Payload) : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const p = payload();
  const deadlineAt = p?.deadlineAt;
  const records = p?.records;
  if (typeof deadlineAt !== 'number' || !Number.isFinite(deadlineAt) || !Array.isArray(records)) {
    process.exit(0);
    return;
  }
  // A report whose deadline already passed is not sent at all.
  if (deadlineAt <= Date.now()) {
    process.exit(0);
    return;
  }
  // The hard bound: the process never outlives the report budget, even if a receiver stalls.
  setTimeout(() => process.exit(0), deadlineAt - Date.now());
  try {
    const endpoint = readEndpoint(homeFolder());
    if (endpoint !== null) await postRecords(endpoint, records, undefined, Math.max(1, deadlineAt - Date.now()));
  } catch {}
  process.exit(0);
}

void main().catch(() => process.exit(0));
