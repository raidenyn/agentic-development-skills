// The folder one root session has under `<git common dir>/agent-harness/<area>`, shared by the usage
// ledger and the record of started calls.
import { join } from 'node:path';
import { gitCommonDir } from '../../../api/lib/state.mts';

export type SessionName = { host: string; session: string };

// The rule `state.mts` uses for session folders, kept here so that file, which every tool ships,
// does not change.
export const cleanName = (id: string): string => {
  const s = id.replace(/[^A-Za-z0-9._-]/g, '_');
  return s === '' || /^\.+$/.test(s) ? `_${s}` : s;
};

export const sessionFolderName = ({ host, session }: SessionName): string => `${cleanName(host)}-${cleanName(session)}`;

// Asked of git once per checkout: a turn end asks for the folder once for each agent it has seen.
const commons = new Map<string, string>();

/** <git common dir>/agent-harness/<area>; git is asked once per checkout. */
export function commonArea(repoRoot: string, area: string): string {
  let common = commons.get(repoRoot);
  if (common === undefined) {
    common = gitCommonDir(repoRoot);
    commons.set(repoRoot, common);
  }
  return join(common, 'agent-harness', area);
}
