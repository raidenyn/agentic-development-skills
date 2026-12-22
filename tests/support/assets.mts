// Paths of the built tool folders under dist/skills/, and the only way a test loads a built module.
// Installed-copy tests must read the build output because install/update/check copy or compare the
// tool's own folder (design D5). Each path is checked when it is read, so a test that runs before
// the build fails naming the command that writes it. Unit tests never import this file: they read
// nothing under dist/.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Returns `dir`, or throws naming `pnpm run build` when the build has not written it. */
export function requireBuilt(dir: string): string {
  if (!existsSync(dir)) throw new Error(`${dir} is missing: run pnpm run build`);
  return dir;
}

const built = (skill: string, tool: string): string =>
  requireBuilt(join(root, 'dist', 'skills', skill, 'assets', tool));

export const ASSETS = {
  get hookRuntime(): string {
    return built('agent-harness-hook-runtime', 'hook-runtime');
  },
  get verifyGate(): string {
    return built('agent-harness-verify-gate', 'verify-gate');
  },
  get hookedRules(): string {
    return built('agent-harness-hooked-rules', 'hooked-rules');
  },
  get instructionFiles(): string {
    return built('agent-harness-instruction-files', 'instruction-files');
  },
  get commits(): string {
    return built('agent-harness-commits', 'commits');
  },
  get conductor(): string {
    return built('project-conductor', 'conductor');
  },
};

/** Imports a built `.mjs` module by its computed path. Cast the result to the source module's type. */
export async function importAsset<T>(path: string): Promise<T> {
  return (await import(pathToFileURL(path).href)) as T;
}
