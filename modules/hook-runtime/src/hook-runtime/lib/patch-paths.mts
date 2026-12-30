// The paths the file headers of a `patch` call's text name, in patch order. Inside an update section
// an indented line is file content, so only there leading spaces stop a line from being a header.
const PATCH_HEADER = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/;

export function patchPaths(patchText: unknown): string[] {
  if (typeof patchText !== 'string') return [];
  const paths: string[] = [];
  let updating = false;
  for (const line of patchText.split(/\r?\n/)) {
    const match = PATCH_HEADER.exec(updating ? line.trimEnd() : line.trim());
    if (!match) continue;
    updating = match[1] === 'Update File' || match[1] === 'Move to';
    paths.push(match[2]!.trim());
  }
  return paths;
}
