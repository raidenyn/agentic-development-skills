// The scenario check over a checkout (spec "Changed tests of a scenario"): the tests changed since the base, their
// text there and now, and the scenarios they name. Git is reached only through the given runner.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { byWords, changedLinks, isTestPath, isUpdated, scenariosOf } from './scenario-links.mts';
import type { Scenario, TestChange, Unmatched } from './scenario-links.types.mts';
import type { CheckInput, GitRun } from './scenario-check.types.mts';

const SPECS = 'openspec/specs';
const CHANGES = 'openspec/changes';
// A user's grep settings would change the output that is parsed.
const GREP = ['lineNumber', 'column', 'fullName']
  .flatMap((key) => ['-c', `grep.${key}=false`])
  .concat('-c', 'grep.patternType=basic', 'grep');
const BASES = ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'];

// The text a git call printed; a failed, cut or timed out call ends the check.
async function read(git: GitRun, args: string[]): Promise<string> {
  const result = await git(args);
  if (result.code !== 0 || result.truncated) throw new Error(`git ${args[0]} failed`);
  return result.stdout;
}

/** The commit the checkout is compared with: the merge base with `base`, else with the default branch, else HEAD. */
export async function baseCommit(git: GitRun, base?: string): Promise<string> {
  for (const ref of base === undefined ? BASES : [base]) {
    const result = await git(['merge-base', 'HEAD', ref]);
    if (result.code === 0) return result.stdout.trim();
  }
  if (base !== undefined) throw new Error(`no merge base with ${base}`);
  return (await read(git, ['rev-parse', '--verify', 'HEAD'])).trim();
}

function textOf(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

const list = (stdout: string): string[] => stdout.split('\0').filter((path) => path !== '');

// The test paths changed since the base, untracked ones included, and which of them the base has.
async function changedTests(git: GitRun, base: string): Promise<{ old: string[]; all: string[] }> {
  const diff = (filter: string) =>
    read(git, ['diff', '--name-only', '--no-renames', '--relative', '-z', `--diff-filter=${filter}`, base, '--']);
  const [old, added, untracked] = await Promise.all([
    diff('a'),
    diff('A'),
    read(git, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const known = list(old).filter(isTestPath);
  return { old: known, all: [...known, ...[...list(added), ...list(untracked)].filter(isTestPath)] };
}

// The spec files that have scenarios at the base, each with its scenario names.
async function specIndex(git: GitRun, base: string): Promise<Map<string, string[]>> {
  const result = await git([...GREP, '-z', '--no-color', '-e', '^#### Scenario:', base, '--', SPECS]);
  if (result.code === 1) return new Map();
  if (result.code !== 0 || result.truncated) throw new Error('git grep failed');
  const index = new Map<string, string[]>();
  for (const line of result.stdout.split('\n')) {
    const at = line.indexOf('\0');
    if (at === -1) continue;
    const path = line.slice(line.indexOf(':') + 1, at);
    index.set(path, [...(index.get(path) ?? []), line.slice(at + 1).replace(/^#### Scenario:\s*/, '')]);
  }
  return index;
}

const capabilityOf = (path: string): string => path.slice(SPECS.length + 1).replace(/\/spec\.md$/, '');

// Every open change's delta for a capability.
function deltasOf(root: string, capability: string): string[] {
  const dir = join(root, CHANGES);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name !== 'archive')
    .map((name) => textOf(join(dir, name, 'specs', capability, 'spec.md')))
    .filter((text) => text !== null);
}

// The links whose scenario is as it was at the base. One updated scenario of a shared name is enough.
async function unchanged(input: CheckInput, base: string, links: Unmatched[]): Promise<Unmatched[]> {
  const capabilities = new Set(links.flatMap((link) => link.scenarios.map((scenario) => scenario.capability)));
  const old = new Map<string, Scenario[]>();
  await Promise.all(
    [...capabilities].map(async (capability) => {
      const path = `${SPECS}/${capability}/spec.md`;
      old.set(capability, scenariosOf(capability, await read(input.git, ['show', `${base}:./${path}`])));
    }),
  );
  const updated = ({ capability, name }: { capability: string; name: string }) => {
    const spec = textOf(join(input.root, SPECS, capability, 'spec.md'));
    const deltas = deltasOf(input.root, capability);
    return old.get(capability)!.some((was) => was.name === name && isUpdated(was, spec, deltas));
  };
  return links.filter((link) => !link.scenarios.some(updated));
}

/** The tests changed since the base whose scenario did not change with them. */
export async function unmatchedScenarios(input: CheckInput): Promise<Unmatched[]> {
  if (!existsSync(join(input.root, SPECS))) return [];
  const { git, root } = input;
  const base = await baseCommit(git, input.base);
  const tests = await changedTests(git, base);
  if (tests.old.length === 0) return [];
  const index = await specIndex(git, base);
  const scenarios: Scenario[] = [...index].flatMap(([path, names]) =>
    names.map((name) => ({ capability: capabilityOf(path), requirement: '', name: name.trim(), text: '' })),
  );
  const before = new Map(
    await Promise.all(tests.old.map(async (path) => [path, await read(git, ['show', `${base}:./${path}`])] as const)),
  );
  const changes: TestChange[] = tests.all.map((path) => ({
    path,
    before: before.get(path) ?? null,
    after: textOf(join(root, path)),
  }));
  return unchanged(input, base, changedLinks(changes, byWords(scenarios)));
}
