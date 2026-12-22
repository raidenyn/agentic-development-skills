// The plug-ins that ship inside the engine until they have tools of their own.
import conductorGuards from '../plugins/conductor-guards.mts';
import superspecGuards from '../plugins/superspec-guards.mts';
import type { PluginSet } from './plugin-set.types.mts';

export const BUILTIN: PluginSet = {
  plugins: [
    { tool: 'conductor-guards', rules: [], plugin: conductorGuards },
    { tool: 'superspec-guards', rules: [], plugin: superspecGuards },
  ],
  issues: [],
};
