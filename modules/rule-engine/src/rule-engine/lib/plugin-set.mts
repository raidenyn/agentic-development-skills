// What the loaded plug-ins offer by name (design D3): a stop or proof name two plug-ins offer is
// kept out of that name, with an issue that names both tools.
import type { PluginSet } from './plugin-set.types.mts';
import type { Proof, Stop } from '../../../api/lib/plugin.types.mts';
import type { RuleIssue } from './rules.types.mts';

type Named<T> = Map<string, { tool: string; value: T }>;

function collect<T>(set: PluginSet, kind: 'stops' | 'proofs', issues: RuleIssue[]): Named<T> {
  const owners = new Map<string, { tool: string; value: T }[]>();
  for (const { tool, plugin } of set.plugins) {
    for (const [name, value] of Object.entries((plugin?.[kind] ?? {}) as Record<string, T>)) {
      owners.set(name, [...(owners.get(name) ?? []), { tool, value }]);
    }
  }
  const offered: Named<T> = new Map();
  for (const [name, list] of owners) {
    if (list.length === 1) offered.set(name, list[0]!);
    else {
      const tools = list.map((entry) => entry.tool).join(' and ');
      issues.push({ path: list[0]!.tool, message: `${kind.slice(0, -1)} "${name}" is offered by ${tools}` });
    }
  }
  return offered;
}

export function offers(set: PluginSet): {
  stops: Map<string, { tool: string; stop: Stop<any> }>;
  proofs: Map<string, { tool: string; proof: Proof<any> }>;
  issues: RuleIssue[];
} {
  const issues: RuleIssue[] = [];
  const stops = collect<Stop<any>>(set, 'stops', issues);
  const proofs = collect<Proof<any>>(set, 'proofs', issues);
  return {
    stops: new Map([...stops].map(([name, { tool, value }]) => [name, { tool, stop: value }])),
    proofs: new Map([...proofs].map(([name, { tool, value }]) => [name, { tool, proof: value }])),
    issues,
  };
}
