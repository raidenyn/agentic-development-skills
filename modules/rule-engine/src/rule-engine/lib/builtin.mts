// The guards that are still inside the engine, given to the installed plug-in tools of the same name
// until each tool holds its own.
import conductorGuards from '../plugins/conductor-guards.mts';
import superspecGuards from '../plugins/superspec-guards.mts';
import type { RulePlugin } from '../../../api/lib/plugin.types.mts';
import type { PluginSet } from './plugin-set.types.mts';

const GUARDS: Record<string, RulePlugin> = {
  'conductor-guards': conductorGuards,
  'superspec-guards': superspecGuards,
};

/** Every built-in guard, with no rules: the set of a test that runs the engine from source. */
export const BUILTIN: PluginSet = {
  plugins: Object.entries(GUARDS).map(([tool, plugin]) => ({ tool, rules: [], plugin })),
  issues: [],
};

export const withBuiltin = (set: PluginSet): PluginSet => ({
  ...set,
  plugins: set.plugins.map((entry) =>
    Object.hasOwn(GUARDS, entry.tool) ? { ...entry, plugin: GUARDS[entry.tool]! } : entry,
  ),
});
