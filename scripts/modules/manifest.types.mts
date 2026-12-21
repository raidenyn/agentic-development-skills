import type { Finding } from './finding.types.mts';

export type Layer = 'foundation' | 'checks' | 'workflow' | 'onboarding';

export interface ExtensionPoint {
  name: string;
  description: string;
}

export interface Offers {
  api: string[];
  contracts: string[];
  extensionPoints: ExtensionPoint[];
}

export interface ToolEntry {
  skill: string;
  copy: string[];
}

export interface MisplacedEntry {
  path: string;
  target: string;
  reason: string;
  marker?: string;
}

/** The contents of modules/<name>/module.json. */
export interface Manifest {
  name: string;
  description: string;
  layer: Layer;
  uses: string[];
  external: string[];
  offers: Offers;
  specs: string[];
  tools: Record<string, ToolEntry>;
  misplaced: MisplacedEntry[];
}

/** The contents of modules/repo.json. */
export interface RepoManifest {
  specs: string[];
}

/** Every module of a repository with the problems found while loading them. */
export interface ModuleSet {
  root: string;
  modules: Map<string, Manifest>;
  repo: RepoManifest;
  findings: Finding[];
}
