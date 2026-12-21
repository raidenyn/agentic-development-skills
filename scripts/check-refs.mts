// Checks that every git ref a marketplace file pins is a tag on the remote. The Pages job runs it
// from a copy outside the checkout, because the release tag it builds from may be an old release
// whose tree has no such script; it imports only Node built-ins so it runs from any folder.
//
// Usage: node check-refs.mts <marketplace.json> [--remote origin]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The distinct refs the plugins of a marketplace pin that are not among the remote tag names. */
export function missingRefs(marketplace: unknown, remoteRefs: readonly string[]): string[] {
  const plugins = (marketplace as { plugins?: unknown } | null)?.plugins;
  if (!Array.isArray(plugins)) return [];
  const known = new Set(remoteRefs);
  const missing = new Set<string>();
  for (const plugin of plugins) {
    const ref = plugin?.source?.ref;
    if (typeof ref === 'string' && !known.has(ref)) missing.add(ref);
  }
  return [...missing];
}

/** Tag names from `git ls-remote --tags` output, peeled `^{}` lines folded into their tag. */
function tagNames(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split('\n')) {
    const name = /\trefs\/tags\/(.+?)(\^\{\})?$/.exec(line)?.[1];
    if (name !== undefined) names.push(name);
  }
  return names;
}

function main(argv: string[]): number {
  const remoteAt = argv.indexOf('--remote');
  const remote = remoteAt >= 0 ? (argv[remoteAt + 1] ?? 'origin') : 'origin';
  const file = argv.find((arg, i) => !arg.startsWith('--') && (remoteAt < 0 || i !== remoteAt + 1));
  if (file === undefined) {
    console.error('usage: node check-refs.mts <marketplace.json> [--remote origin]');
    return 2;
  }
  const listed = spawnSync('git', ['ls-remote', '--tags', remote], { encoding: 'utf8' });
  if (listed.error !== undefined || listed.status !== 0) {
    console.error(`git ls-remote --tags ${remote} failed: ${listed.error?.message ?? listed.stderr.trim()}`);
    return 2;
  }
  const missing = missingRefs(JSON.parse(readFileSync(file, 'utf8')), tagNames(listed.stdout));
  for (const ref of missing) console.error(`ref ${ref} is not on the remote`);
  return missing.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
