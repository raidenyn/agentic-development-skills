// A bundled package.json or requirements file: what it installs and runs on installation.
import type { RuleFinding } from './scan.types.mts';

const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'];
const HOOKS = ['preinstall', 'install', 'postinstall', 'prepare'];

export const isRequirements = (name: string): boolean => /^requirements.*\.txt$/i.test(name);
export const isManifest = (name: string): boolean => name === 'package.json' || isRequirements(name);

const isMapping = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const error = (rule: string, line: number, message: string): RuleFinding => ({
  level: 'error',
  rule,
  line,
  message,
});

const lineOf = (text: string, key: string): number => {
  const at = text.split('\n').findIndex((line) => line.includes(`"${key}"`));
  return at < 0 ? 1 : at + 1;
};

function parse(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\ufeff/, ''));
  } catch {
    return undefined;
  }
}

const hasEntries = (value: unknown): boolean => isMapping(value) && Object.keys(value).length > 0;

function hooks(manifest: Record<string, unknown>, text: string): RuleFinding[] {
  const scripts = isMapping(manifest.scripts) ? manifest.scripts : {};
  return HOOKS.filter((hook) => Object.hasOwn(scripts, hook)).map((hook) =>
    error('install-hook', lineOf(text, hook), `script '${hook}' runs when the package is installed`),
  );
}

function packageJson(text: string, siblings: ReadonlySet<string>): RuleFinding[] {
  const manifest = parse(text);
  if (manifest === undefined) return [error('program-not-inspected', 1, 'package.json is not valid JSON')];
  if (!isMapping(manifest)) return [];
  const installs = hasEntries(manifest.dependencies) || hasEntries(manifest.optionalDependencies);
  if (!installs || LOCKS.some((lock) => siblings.has(lock))) return hooks(manifest, text);
  return [
    ...hooks(manifest, text),
    error('unlocked-dependencies', lineOf(text, 'dependencies'), 'dependencies without a lock file beside them'),
  ];
}

function isPinned(line: string): boolean {
  const requirement = line.split(';')[0]!;
  return requirement.includes('==') && !requirement.includes('.*');
}

function requirements(text: string): RuleFinding[] {
  return text.split('\n').flatMap((raw, index) => {
    const requirement = raw.replace(/(^|\s)#.*$/, '').trim();
    if (requirement === '' || requirement.startsWith('-') || isPinned(requirement)) return [];
    return [error('unlocked-dependencies', index + 1, 'requirement without an exact version')];
  });
}

export function scanManifest(name: string, text: string, siblings: ReadonlySet<string>): RuleFinding[] {
  if (name === 'package.json') return packageJson(text, siblings);
  return isRequirements(name) ? requirements(text) : [];
}
