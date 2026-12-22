import { CommandError, fail } from './github.mts';
import type { CallResult, Caller } from './conductor.types.mts';

function advanceJsonScan(ch: string, scan: { depth: number; quoted: boolean; escaped: boolean }): boolean {
  if (scan.quoted) {
    if (scan.escaped) scan.escaped = false;
    else if (ch === '\\') scan.escaped = true;
    else if (ch === '"') scan.quoted = false;
    return false;
  }
  if (ch === '"') scan.quoted = true;
  else if (ch === '[' || ch === '{') scan.depth += 1;
  else if (ch === ']' || ch === '}') {
    scan.depth -= 1;
    return scan.depth === 0;
  }
  return false;
}

// The end offset of the first complete JSON object or array in `text`, or -1 when it is not closed.
function endOfJsonValue(text: string): number {
  const scan = { depth: 0, quoted: false, escaped: false };
  for (let i = 0; i < text.length; i++) {
    if (advanceJsonScan(text[i]!, scan)) return i + 1;
  }
  return -1;
}

// `gh api --paginate` prints one JSON array per page; any number of them is one list.
function decodeJsonPages(name: string, r: CallResult): unknown[] {
  if (r.code !== 0) fail(name, r);
  let rest = r.stdout.trim();
  const all: unknown[] = [];
  while (rest.length > 0) {
    const end = endOfJsonValue(rest);
    if (end < 0) throw new CommandError(`${name}: exit 0: output is not JSON`);
    let value: unknown;
    try {
      value = JSON.parse(rest.slice(0, end));
    } catch {
      throw new CommandError(`${name}: exit 0: output is not JSON`);
    }
    if (!Array.isArray(value)) throw new CommandError(`${name}: exit 0: unexpected answer`);
    all.push(...value);
    rest = rest.slice(end).trimStart();
  }
  return all;
}

/** Every entry of a paged GitHub list. */
export async function readRestList(gh: Caller, path: string, name: string): Promise<any[]> {
  return decodeJsonPages(name, await gh(['api', '--paginate', path]));
}
