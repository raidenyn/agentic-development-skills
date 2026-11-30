// A minimal skills repository for the validate and build-pages suites, ported from Python's
// make_repo. Every skill gets one sorted marketplace entry with the same test description.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Writes a skills repo under dir and returns its root. */
export async function makeRepo(dir: string, skills: Record<string, Record<string, string>>): Promise<string> {
  const root = join(dir, 'repo');
  for (const [name, files] of Object.entries(skills)) {
    for (const [filename, content] of Object.entries(files)) {
      const path = join(root, 'skills', name, filename);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf8');
    }
  }
  const market = {
    name: 'test-marketplace',
    owner: { name: 'Test' },
    plugins: Object.keys(skills)
      .sort()
      .map((name) => ({
        name,
        source: `./skills/${name}`,
        description: `${name} test skill.`,
        category: 'development',
      })),
  };
  const pluginDir = join(root, '.claude-plugin');
  await mkdir(pluginDir, { recursive: true });
  await writeFile(join(pluginDir, 'marketplace.json'), `${JSON.stringify(market, null, 2)}\n`, 'utf8');
  return root;
}
