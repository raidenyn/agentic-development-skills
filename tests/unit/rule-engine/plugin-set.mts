// The set the engine's cross-module tests run with: the guard still inside the engine and the
// superspec plug-in from its source.
import { BUILTIN } from '../../../modules/rule-engine/src/rule-engine/lib/builtin.mts';
import superspecGuards from '../../../modules/superspec-guards/src/superspec-guards/plugin.mts';

export const PLUGINS = {
  plugins: [...BUILTIN.plugins, { tool: 'superspec-guards', rules: [], plugin: superspecGuards }],
  issues: [],
};
