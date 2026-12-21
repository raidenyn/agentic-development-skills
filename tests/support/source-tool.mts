// A real handler from source: a temp tool folder whose handler.mjs re-exports modules/<tool>/src/<tool>/handler.mts.
// The supervisor's worker loads handler.mjs, so the real handler runs from source under the unit
// preload (and its git lookups stay inside the file system).
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tempDir, type TempDir } from './temp.mts';

const repo = join(import.meta.dirname, '..', '..');

export async function sourceTool(tool: 'verify-gate' | 'hooked-rules'): Promise<TempDir> {
  const dir = await tempDir();
  copyFileSync(join(repo, 'modules', tool, 'src', tool, 'tool.json'), join(dir.dir, 'tool.json'));
  const handler = pathToFileURL(join(repo, 'modules', tool, 'src', tool, 'handler.mts')).href;
  await dir.write('handler.mjs', `export { default } from '${handler}';\n`);
  return dir;
}
