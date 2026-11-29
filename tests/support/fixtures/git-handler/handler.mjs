// Fixture handler: answers with the git common dir its worker sees, so a unit test proves the
// preload's file-system git lookup reaches handler workers.
import { gitCommonDir } from '../../../../src/shared/lib/state.mts';

export default {
  name: 'git-fixture',
  events: ['prompt'],
  handle(_event, ctx) {
    return { context: gitCommonDir(ctx.repoRoot) };
  },
};
