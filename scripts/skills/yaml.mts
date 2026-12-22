// Loads the yaml package for the one job that needs a YAML parser: build-pages finds the place of the
// release stamp in a SKILL.md with it. The package is imported lazily, so every other command works
// without node_modules.

/** Raised when the optional yaml package cannot be loaded. */
export class MissingYamlError extends Error {
  constructor() {
    super('yaml is required: pnpm install --frozen-lockfile');
    this.name = 'MissingYamlError';
  }
}

let yamlModule: typeof import('yaml') | null = null;

/** Loads the yaml package once; throws MissingYamlError when it is not installed. */
export async function loadYaml(): Promise<typeof import('yaml')> {
  if (yamlModule !== null) return yamlModule;
  try {
    yamlModule = await import('yaml');
  } catch {
    throw new MissingYamlError();
  }
  return yamlModule;
}
