import type { Caller, RunInfo, RunsReader, RunsQuery, Store } from './conductor.types.mts';
import { CommandError, decodeJson, fail } from './github.mts';

const LIST = 't3 workflow store list';
const SET = 't3 workflow store set';
const DELETE = 't3 workflow store delete';
const RUNS = 't3 workflow list';
/** Every run status T3 offers, so an all-status read asks each status beside one unfiltered snapshot. */
export const RUN_STATUSES = ['running', 'waiting', 'paused', 'completed', 'stopped', 'skipped', 'cancelled'];

function rows(name: string, value: unknown): Record<string, any>[] {
  if (!Array.isArray(value)) throw new CommandError(`${name}: the answer is not a list`);
  return value;
}

/** `t3 workflow store list` rows as `{ key, value }`; a failed call throws. */
async function list(t3: Caller, prefix: string): Promise<{ key: string; value: unknown }[]> {
  const body = decodeJson(LIST, await t3(['workflow', 'store', 'list', prefix, '--json']));
  return rows(LIST, body).map((row) => ({ key: String(row.key), value: row.value }));
}

/** The workflow store over the command line: `get`, `put` and `delete`; `update` starts a tick instead. */
export function commandStore(t3: Caller): Store {
  return {
    async get(key) {
      const found = (await list(t3, key)).find((row) => row.key === key);
      return found === undefined ? null : found.value;
    },
    async put(key, value) {
      const r = await t3(['workflow', 'store', 'set', key, JSON.stringify(value)]);
      if (r.code !== 0) fail(SET, r);
      return null;
    },
    async delete(key) {
      const r = await t3(['workflow', 'store', 'delete', key]);
      if (r.code !== 0) fail(DELETE, r);
      return null;
    },
    async update() {
      throw new CommandError('the command line store has no update; start a tick');
    },
    async entries(prefix) {
      const found = await list(t3, prefix);
      return found.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    },
  };
}

/** One `t3 workflow list` row as the fields `RunInfo` keeps; `runId` is the command line's id. */
function runInfo(row: Record<string, any>): RunInfo {
  const info: RunInfo = {
    id: String(row.runId ?? row.id),
    key: typeof row.key === 'string' ? row.key : '',
    title: typeof row.title === 'string' ? row.title : '',
    status: String(row.status),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    startedAt: typeof row.startedAt === 'string' ? row.startedAt : '',
  };
  if (typeof row.detail === 'string') info.detail = row.detail;
  if (typeof row.endedAt === 'string') info.endedAt = row.endedAt;
  return info;
}

function listArgs(q: RunsQuery, status: string | undefined): string[] {
  const args = ['workflow', 'list'];
  if (status !== undefined) args.push('--status', status);
  if (q.tag !== undefined) args.push('--tag', q.tag);
  args.push('--json');
  return args;
}

/** Lists runs through `t3 workflow list`: one call per status, by tag; a key prefix is a tick's job. */
export function commandRuns(t3: Caller): RunsReader {
  return async (q) => {
    if (q.keyPrefix !== undefined) {
      throw new CommandError('the command line cannot list runs by key prefix; start a tick');
    }
    const statuses: (string | undefined)[] = q.statuses.length === 0 ? [undefined, ...RUN_STATUSES] : q.statuses;
    const seen = new Map<string, RunInfo>();
    for (const status of statuses) {
      const body = rows(RUNS, decodeJson(RUNS, await t3(listArgs(q, status))));
      for (const row of body) {
        if (row.workflow !== q.workflow) continue;
        const info = runInfo(row);
        seen.set(info.id, info);
      }
    }
    return [...seen.values()];
  };
}
