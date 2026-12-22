// A minimal skills repository for the validate and build-pages suites, ported from Python's
// make_repo. A key `name` puts the skill in the module DEFAULT_MODULE, a key `module/name` in that
// module; every skill gets one marketplace entry, sorted by name, with the same test description.
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** The module a skill key without a `module/` prefix goes into; makeRepo always creates it. */
export const DEFAULT_MODULE = 'demo';

type SkillKey = { module: string; name: string };

/** Splits a makeRepo key into its module and skill name. */
function splitKey(key: string): SkillKey {
  const cut = key.indexOf('/');
  return cut === -1 ? { module: DEFAULT_MODULE, name: key } : { module: key.slice(0, cut), name: key.slice(cut + 1) };
}

/** The repo-relative folder of a skill: modules/<module>/skills/<name>. */
export function skillRel(name: string, module: string = DEFAULT_MODULE): string {
  return `modules/${module}/skills/${name}`;
}

/** Python's list.sort(key=lambda p: p["name"]): code-unit order. */
function byName(left: SkillKey, right: SkillKey): number {
  if (left.name < right.name) return -1;
  return left.name > right.name ? 1 : 0;
}

/** Writes a skills repo under dir and returns its root. */
export async function makeRepo(dir: string, skills: Record<string, Record<string, string>>): Promise<string> {
  const root = join(dir, 'repo');
  await mkdir(join(root, 'modules', DEFAULT_MODULE), { recursive: true });
  for (const [key, files] of Object.entries(skills)) {
    const { module, name } = splitKey(key);
    for (const [filename, content] of Object.entries(files)) {
      const path = join(root, skillRel(name, module), filename);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf8');
    }
  }
  const market = {
    name: 'test-marketplace',
    owner: { name: 'Test' },
    plugins: Object.keys(skills)
      .map(splitKey)
      .sort(byName)
      .map(({ module, name }) => ({
        name,
        source: `./${skillRel(name, module)}`,
        description: `${name} test skill.`,
        category: 'development',
      })),
  };
  const pluginDir = join(root, '.claude-plugin');
  await mkdir(pluginDir, { recursive: true });
  await writeFile(join(pluginDir, 'marketplace.json'), `${JSON.stringify(market, null, 2)}\n`, 'utf8');
  return root;
}

/**
 * Writes the repo's dist/skills/<name>/ as the build would for skills without tools: a copy of every
 * skill folder, symlinks kept as links. build-pages reads its skill files from there.
 */
export function writeDist(root: string): void {
  const dist = join(root, 'dist', 'skills');
  rmSync(dist, { recursive: true, force: true });
  const modules = join(root, 'modules');
  if (!existsSync(modules)) return;
  for (const module of readdirSync(modules)) {
    const skills = join(modules, module, 'skills');
    if (!existsSync(skills)) continue;
    for (const name of readdirSync(skills)) {
      cpSync(join(skills, name), join(dist, name), { recursive: true, verbatimSymlinks: true });
    }
  }
}

const readMarket = async (root: string): Promise<any> =>
  JSON.parse(await readFile(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));

/** Adds each group's folder, manifest and entry, and sets its members' category. */
export async function writeGroups(root: string, groups: Record<string, string[]>): Promise<void> {
  const market = await readMarket(root);
  for (const [name, members] of Object.entries(groups)) {
    for (const entry of market.plugins) if (members.includes(entry.name)) entry.category = name;
    market.plugins.push({ name, source: `./groups/${name}`, description: `${name} test group.`, category: name });
    const dir = join(root, 'groups', name, '.claude-plugin');
    await mkdir(dir, { recursive: true });
    const manifest = { name, dependencies: [...members].sort() };
    await writeFile(join(dir, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
  await writeFile(join(root, '.claude-plugin', 'marketplace.json'), `${JSON.stringify(market, null, 2)}\n`, 'utf8');
}
