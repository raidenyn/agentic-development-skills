import { CommandError, decodeJson, isNotFound } from './github.mts';
import type { ChangeRead, ClaimFacts, Deps } from './conductor.types.mts';

const CHANGES = 'openspec/changes';
const ARCHIVE = `${CHANGES}/archive`;
/** GitHub lists at most this many entries of a folder. */
const FULL_LIST = 1000;

/** The folders directly under `path` at `ref`; a path the tree does not hold has none. */
async function foldersAt(deps: Deps, repo: string, path: string, ref: string): Promise<string[]> {
  const name = 'gh api contents';
  const r = await deps.gh(['api', `repos/${repo}/contents/${path}?ref=${ref}`]);
  if (isNotFound(r)) return [];
  const list = decodeJson(name, r);
  if (!Array.isArray(list)) throw new CommandError(`${name}: exit 0: ${path} is no folder`);
  if (list.length >= FULL_LIST) throw new CommandError(`${name}: ${path} holds ${FULL_LIST} entries or more`);
  return list.filter((entry) => entry?.type === 'dir').map((entry) => String(entry.name));
}

/** The change folders of the tree at `ref`, active and archived, each with its closing slash. */
async function changesAt(deps: Deps, repo: string, ref: string): Promise<string[]> {
  const active = (await foldersAt(deps, repo, CHANGES, ref)).filter((name) => name !== 'archive');
  const archived = await foldersAt(deps, repo, ARCHIVE, ref);
  return [...active.map((name) => `${CHANGES}/${name}/`), ...archived.map((name) => `${ARCHIVE}/${name}/`)];
}

/** The change's name: the folder's, without the date prefix of an archived one. */
function changeName(folder: string): string {
  const name = folder.split('/').at(-2) ?? '';
  return folder.startsWith(`${ARCHIVE}/`) ? name.replace(/^\d{4}-\d{2}-\d{2}-/, '') : name;
}

async function mergeBase(deps: Deps, repo: string, base: string, head: string): Promise<string> {
  const name = 'gh api compare';
  const r = await deps.gh(['api', `repos/${repo}/compare/${base}...${head}?per_page=100`]);
  const sha = (decodeJson(name, r) as { merge_base_commit?: { sha?: unknown } } | null)?.merge_base_commit?.sha;
  if (typeof sha !== 'string' || sha === '') throw new CommandError(`${name}: exit 0: no merge base commit`);
  return sha;
}

/**
 * The one change the branch adds at `head`: a folder the tree of `head` holds and the tree of its merge base with the
 * default branch does not, or why there is not exactly one. The trees are listed, since GitHub cuts compared files.
 */
export async function readChange(
  deps: Deps,
  facts: Pick<ClaimFacts, 'repo' | 'defaultBranch'>,
  head: string,
): Promise<ChangeRead> {
  const base = await mergeBase(deps, facts.repo, facts.defaultBranch, head);
  const before = new Set(await changesAt(deps, facts.repo, base));
  const added = (await changesAt(deps, facts.repo, head)).filter((folder) => !before.has(folder));
  const folder = added[0];
  if (folder === undefined) return { ok: false, reason: 'the branch adds no change folder' };
  if (added.length > 1) {
    return { ok: false, reason: `the branch adds ${added.length} change folders: ${added.join(', ')}` };
  }
  return { ok: true, change: changeName(folder), folder };
}
