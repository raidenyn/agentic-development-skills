// Fixture builders for the module-tooling unit tests.

export type Json = Record<string, unknown>;

export function manifest(name: string, extra: Json = {}): Json {
  return {
    name,
    description: `The ${name} module.`,
    layer: 'checks',
    uses: [],
    external: [],
    offers: { api: [], contracts: [], extensionPoints: [] },
    specs: [],
    tools: {},
    misplaced: [],
    ...extra,
  };
}

export function tree(manifests: Json[], repo: Json = { specs: [] }): Record<string, string> {
  const files: Record<string, string> = { 'modules/repo.json': JSON.stringify(repo) };
  for (const m of manifests) files[`modules/${String(m.name)}/module.json`] = JSON.stringify(m);
  return files;
}
