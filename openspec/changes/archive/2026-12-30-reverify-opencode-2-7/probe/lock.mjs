// Writes .agents/harness/lock.json for every tool folder in the scratch repository (run from its root).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = '.agents/harness';
const tools = {};
for (const tool of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const dir = root + '/' + tool.name;
  const files = {};
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())) {
    const path = f.parentPath + '/' + f.name;
    files[path.slice(dir.length + 1)] = createHash('sha256').update(readFileSync(path)).digest('hex');
  }
  tools[tool.name] = { version: JSON.parse(readFileSync(dir + '/tool.json', 'utf8')).version, files };
}
writeFileSync(root + '/lock.json', JSON.stringify({ version: 1, tools }, null, 1));
