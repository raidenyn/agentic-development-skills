// Legacy paths (design D5), porting veles's `_check_legacy`: for each checked file, the first matching
// `legacy` pattern in config order gives `is a legacy path; <hint>`. A pattern ending in `/` is a folder
// prefix, one without `/` a basename anywhere, any other an exact path. `CLAUDE.md` belongs to the
// `claudeMd` mode (D6), so a file named `CLAUDE.md` never gets a legacy finding.
import type { Finding } from './finding.types.mts';
import type { Settings } from './settings.types.mts';
import type { Snapshot } from './snapshot.types.mts';

const CLAUDE = 'CLAUDE.md';

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** A folder prefix, a basename anywhere or an exact path, as the pattern spells it. */
function matches(pattern: string, path: string, name: string): boolean {
  if (pattern.endsWith('/')) return path.startsWith(pattern);
  if (!pattern.includes('/')) return name === pattern;
  return path === pattern;
}

/** The message of the first matching pattern, or null when no pattern matches. */
function legacyMessage(settings: Settings, path: string, name: string): string | null {
  for (const [pattern, hint] of Object.entries(settings.legacy)) {
    if (matches(pattern, path, name)) return `is a legacy path; ${hint}`;
  }
  return null;
}

/** The legacy paths among the snapshot's files, in file order (the snapshot sorts them). */
export function legacyFindings(settings: Settings, snap: Snapshot): Finding[] {
  const findings: Finding[] = [];
  for (const path of snap.files) {
    const name = basename(path);
    if (name === CLAUDE) continue;
    const message = legacyMessage(settings, path, name);
    if (message !== null) findings.push({ severity: 'error', path, message });
  }
  return findings;
}
