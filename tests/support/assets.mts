// Paths of the built tool folders under dist/skills/, and the only way a test loads a built module.
// Installed-copy tests must read the build output because install/update/check copy or compare the
// tool's own folder (design D5). Each path is checked when it is read, so a test that runs before
// the build fails naming the command that writes it. Unit tests never import this file: they read
// nothing under dist/.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Returns `dir`, or throws naming `pnpm run build` when the build has not written it. */
export function requireBuilt(dir: string): string {
  if (!existsSync(dir)) throw new Error(`${dir} is missing: run pnpm run build`);
  return dir;
}

/** The built folder of `tool`, in the skill its module manifest names. */
const built = (module: string, tool: string): string => {
  const path = join(root, 'modules', module, 'module.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { tools?: Record<string, { skill?: string }> };
  const skill = manifest.tools?.[tool]?.skill;
  if (skill === undefined) throw new Error(`${path} has no tool ${tool}`);
  return requireBuilt(join(root, 'dist', 'skills', skill, 'assets', tool));
};

export const ASSETS = {
  get hookRuntime(): string {
    return built('hook-runtime', 'hook-runtime');
  },
  get verifyGate(): string {
    return built('verify-gate', 'verify-gate');
  },
  get ruleEngine(): string {
    return built('rule-engine', 'rule-engine');
  },
  get hookedRules(): string {
    return built('hooked-rules', 'hooked-rules');
  },
  get superspecGuards(): string {
    return built('superspec-guards', 'superspec-guards');
  },
  get conductorGuards(): string {
    return built('execution', 'conductor-guards');
  },
  get instructionFiles(): string {
    return built('instruction-files', 'instruction-files');
  },
  get commits(): string {
    return built('commits', 'commits');
  },
  get conductor(): string {
    return built('execution', 'conductor');
  },
};

/** Imports a built `.mjs` module by its computed path. Cast the result to the source module's type. */
export async function importAsset<T>(path: string): Promise<T> {
  return (await import(pathToFileURL(path).href)) as T;
}
