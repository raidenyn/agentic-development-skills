// The generated block of each module's AGENTS.md: the module's contract, rendered from its manifest.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from './finding.types.mts';
import type { Manifest, ModuleSet } from './manifest.types.mts';
import { MODULES_DIR } from './manifest.mts';

export const BLOCK_START = '<!-- modules:generated -->';
export const BLOCK_END = '<!-- /modules:generated -->';
export const MODULE_ORDER: readonly string[] = [
  'telemetry',
  'hook-runtime',
  'verify-gate',
  'rule-engine',
  'hooked-rules',
  'commits',
  'instruction-files',
  'superspec-guards',
  'planning',
  'execution',
  'onboarding',
];

/** The modules of a set in map order: the fixed order, then any other module by name. */
export function orderedModules(set: ModuleSet): string[] {
  const fixed = MODULE_ORDER.filter((name) => set.modules.has(name));
  const rest = [...set.modules.keys()].filter((name) => !MODULE_ORDER.includes(name)).sort();
  return [...fixed, ...rest];
}

function codes(values: string[]): string {
  return values.length === 0 ? 'none' : values.map((v) => `\`${v}\``).join(', ');
}

function offerLines(m: Manifest): string[] {
  const points = m.offers.extensionPoints.map((p) => `  - \`${p.name}\`: ${p.description}`);
  return [
    `- Offers api: ${codes(m.offers.api)}`,
    `- Offers contracts: ${codes(m.offers.contracts)}`,
    `- Extension points: ${points.length === 0 ? 'none' : ''}`.trimEnd(),
    ...points,
  ];
}

function toolLine(m: Manifest): string {
  const tools = Object.entries(m.tools).map(([tool, entry]) => `\`${tool}\` (skill \`${entry.skill}\`)`);
  return `- Tools: ${tools.length === 0 ? 'none' : tools.join(', ')}`;
}

function contractLines(m: Manifest): string[] {
  return [
    `- Uses: ${codes(m.uses)}`,
    `- External: ${codes(m.external)}`,
    ...offerLines(m),
    toolLine(m),
    `- Specs: ${codes(m.specs)}`,
  ];
}

export function renderBlock(m: Manifest): string {
  return `\n${contractLines(m).join('\n')}\n`;
}

export function applyBlock(agents: string, block: string): string {
  const start = agents.indexOf(BLOCK_START);
  const end = agents.indexOf(BLOCK_END, start + BLOCK_START.length);
  if (start < 0 || end < 0) throw new Error(`missing ${BLOCK_START} or ${BLOCK_END}`);
  return agents.slice(0, start + BLOCK_START.length) + block + agents.slice(end);
}

function agentsPath(name: string): string {
  return `${MODULES_DIR}/${name}/AGENTS.md`;
}

function checkBlock(set: ModuleSet, name: string): Finding[] {
  const file = agentsPath(name);
  const path = join(set.root, file);
  if (!existsSync(path)) return [{ rule: 'map', file, target: 'missing' }];
  const text = readFileSync(path, 'utf8');
  try {
    return applyBlock(text, renderBlock(set.modules.get(name)!)) === text
      ? []
      : [{ rule: 'map', file, target: 'stale' }];
  } catch {
    return [{ rule: 'map', file, target: 'markers' }];
  }
}

export function checkMap(set: ModuleSet): Finding[] {
  return orderedModules(set).flatMap((name) => checkBlock(set, name));
}

/** Writes every module's generated block; a module whose AGENTS.md lacks the markers is a finding. */
export function writeMap(set: ModuleSet): Finding[] {
  const findings: Finding[] = [];
  for (const name of orderedModules(set)) {
    const found = checkBlock(set, name);
    if (found[0]?.target !== 'stale') {
      findings.push(...found);
      continue;
    }
    const file = join(set.root, agentsPath(name));
    writeFileSync(file, applyBlock(readFileSync(file, 'utf8'), renderBlock(set.modules.get(name)!)));
  }
  return findings;
}
