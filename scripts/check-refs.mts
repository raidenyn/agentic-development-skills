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

type Ran = { status: number | null; stdout: string; stderr: string; error?: Error };
/** A command runner; declared here because this file imports nothing but Node built-ins. */
type Run = (cmd: string, args: string[]) => Ran;
type Deps = { run?: Run; read?: (file: string) => string };
type Outcome = { code: number; messages: string[] };

const spawnRun: Run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });
const fail = (message: string): Outcome => ({ code: 2, messages: [message.replace(/\s*\n\s*/g, ' ').trim()] });

function parseArgs(argv: string[]): { file?: string; remote: string } {
  const remoteAt = argv.indexOf('--remote');
  const remote = remoteAt >= 0 ? (argv[remoteAt + 1] ?? 'origin') : 'origin';
  return { file: argv.find((arg, i) => !arg.startsWith('--') && (remoteAt < 0 || i !== remoteAt + 1)), remote };
}

/** The marketplace file as parsed JSON with a plugins array, or the one-line reason it is not. */
function loadMarketplace(file: string, read: (file: string) => string): { value: unknown } | { reason: string } {
  try {
    const value = JSON.parse(read(file));
    if (Array.isArray(value?.plugins)) return { value };
    return { reason: `${file} has no plugins array` };
  } catch (error) {
    return { reason: `cannot read ${file}: ${(error as Error).message}` };
  }
}

/** Runs the check and returns the exit code with the lines to print; exit 2 means it could not run. */
export function checkRefs(argv: string[], deps: Deps = {}): Outcome {
  const { file, remote } = parseArgs(argv);
  if (file === undefined) return fail('usage: node check-refs.mts <marketplace.json> [--remote origin]');
  const loaded = loadMarketplace(file, deps.read ?? ((path) => readFileSync(path, 'utf8')));
  if ('reason' in loaded) return fail(loaded.reason);
  const listed = (deps.run ?? spawnRun)('git', ['ls-remote', '--tags', remote]);
  if (listed.error !== undefined || listed.status !== 0) {
    return fail(`git ls-remote --tags ${remote} failed: ${listed.error?.message ?? listed.stderr}`);
  }
  const missing = missingRefs(loaded.value, tagNames(listed.stdout));
  return { code: missing.length === 0 ? 0 : 1, messages: missing.map((ref) => `ref ${ref} is not on the remote`) };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, messages } = checkRefs(process.argv.slice(2));
  for (const message of messages) console.error(message);
  process.exitCode = code;
}
