// Paths of the built tool folders, and the only way a test loads a built module. Installed-copy
// tests must read the build output because install/update/check copy or compare the tool's own
// folder (design D5).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ASSETS = {
  hookRuntime: join(root, 'skills', 'agent-harness-hook-runtime', 'assets', 'hook-runtime'),
  verifyGate: join(root, 'skills', 'agent-harness-verify-gate', 'assets', 'verify-gate'),
  hookedRules: join(root, 'skills', 'agent-harness-hooked-rules', 'assets', 'hooked-rules'),
  instructionFiles: join(root, 'skills', 'agent-harness-instruction-files', 'assets', 'instruction-files'),
  commits: join(root, 'skills', 'agent-harness-commits', 'assets', 'commits'),
};

/** Imports a built `.mjs` module by its computed path. Cast the result to the source module's type. */
export async function importAsset<T>(path: string): Promise<T> {
  return (await import(pathToFileURL(path).href)) as T;
}
