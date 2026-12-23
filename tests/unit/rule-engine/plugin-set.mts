// The set the engine's cross-module tests run with: both guard plug-ins from their source, in tool name
// order.
import conductorGuards from '../../../modules/execution/src/conductor-guards/plugin.mts';
import superspecGuards from '../../../modules/superspec-guards/src/superspec-guards/plugin.mts';

export const PLUGINS = {
  plugins: [
    { tool: 'conductor-guards', rules: [], plugin: conductorGuards },
    { tool: 'superspec-guards', rules: [], plugin: superspecGuards },
  ],
  issues: [],
};
