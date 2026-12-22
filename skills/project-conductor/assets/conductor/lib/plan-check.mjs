// Generated from modules/execution/src/conductor/lib/plan-check.mts by scripts/build.mts. Do not edit.
import { remoteHead } from './board.mjs';
import { readChange } from './change-folder.mjs';
import { CommandError, decodeJson, isNotFound } from './github.mjs';

/** The text of a file at `ref`, or null when the tree does not hold it. */
async function fileAt(deps, repo, path, ref) {
  const name = 'gh api contents';
  const r = await deps.gh(['api', `repos/${repo}/contents/${encodeURI(path)}?ref=${ref}`]);
  if (isNotFound(r)) return null;
  const content = decodeJson(name, r)?.content;
  if (typeof content !== 'string') throw new CommandError(`${name}: exit 0: ${path} is no file`);
  return Buffer.from(content, 'base64').toString('utf8');
}

/** The schema an `.openspec.yaml` names, or null. */
function schemaOf(text) {
  return /^schema:\s*["']?([\w.-]+)/m.exec(text ?? '')?.[1] ?? null;
}

/** The first file the plan needs and the folder lacks, or null. */
async function missingFile(deps, repo, folder, head) {
  if ((await fileAt(deps, repo, `${folder}tasks.md`, head)) === null) return 'tasks.md';
  if (schemaOf(await fileAt(deps, repo, `${folder}.openspec.yaml`, head)) !== 'superspec') return null;
  return (await fileAt(deps, repo, `${folder}plan.md`, head)) === null ? 'plan.md' : null;
}

/**
 * Whether the branch holds a complete plan at `head`, or at its remote head when `head` is null. A failed read throws;
 * a plan that is not complete gives its reason.
 */
export async function checkPlan(deps, facts, head) {
  const remote = await remoteHead(deps.gh, facts.repo, facts.branch);
  const refuse = (reason) => ({ ok: false, head: remote, reason });
  if (remote === null) return refuse(`the branch ${facts.branch} is not on the remote`);
  if (head !== null && head !== remote) return refuse(`the branch is at ${remote}, not ${head}`);
  const change = await readChange(deps, facts, remote);
  if (!change.ok) return refuse(change.reason);
  if (change.folder.startsWith('openspec/changes/archive/')) return refuse('the change folder is archived already');
  const missing = await missingFile(deps, facts.repo, change.folder, remote);
  if (missing !== null) return refuse(`${change.folder} has no ${missing}`);
  return { ok: true, head: remote, change: change.change, folder: change.folder };
}
