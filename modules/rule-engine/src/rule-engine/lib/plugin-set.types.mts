// The plug-ins the engine runs with. Type-only: never emitted.
import type { RulePlugin } from '../../../api/lib/plugin.types.mts';
import type { RuleIssue } from './rules.types.mts';

export interface LoadedPlugin {
  tool: string;
  rules: { name: string; text: string }[];
  plugin: RulePlugin | null;
}
export interface PluginSet {
  plugins: LoadedPlugin[];
  issues: RuleIssue[];
}
