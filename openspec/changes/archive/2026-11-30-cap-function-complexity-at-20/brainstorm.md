## Design Summary

Refactor the code so that no function under `src/`, `scripts/` or `tests/` has a cognitive complexity
over 20 or is longer than 80 lines, and tighten `biome.json` to hold that.

Measured with Biome 2.6.6 on commit `3386c96`, with `pnpm run check` passing (649 tests):

- 51 functions in 23 files are over the general complexity limit of 15; 28 functions in 17 files are over 20.
  The worst are `dispatch` (69, `runtime.mts`), `main` (52, `claude.mts`), `split` (46, `rules.mts`),
  `toEvent` (45, `claude-adapter.mts`) and `decideOwn` (45, `opencode-adapter.mts`).
- 5 functions are over 80 lines: `setup` (864, `opencode-adapter.mts`), `createRuntime` (203),
  `createHookedRulesHandler` (201), `main` (127, `claude.mts`), `fakeOpencodeServer` (81).

## Alternatives Considered

The target of the limits was put to the user:

### Alternative A: General limit 15, every override at most 20 (chosen)
- **Approach**: Keep the general limit; refactor the functions over 20; lower or delete overrides.
- **Pros**: No limit gets looser; new files stay at 15.
- **Cons**: Some per-file overrides (16 to 20) remain.

### Alternative B: One general limit of 20
- **Approach**: Raise the general limit and delete all complexity overrides.
- **Pros**: Simplest config.
- **Cons**: New code may be more complex than today.
- **Why not chosen**: The user chose A.

### Alternative C: 15 everywhere
- **Approach**: Refactor all 51 functions.
- **Cons**: Largest diff.
- **Why not chosen**: The user chose A.

The user also chose to bring all five long functions to 80 lines, over leaving the length overrides.

For how to refactor, these were weighed (the choice is the agent's, for review):

### Refactor 1: Extract functions along responsibilities, state passed explicitly (chosen)
- **Approach**: Named helpers; closure state that several helpers share becomes a small typed object.
  `opencode-adapter.mts` also moves cohesive groups into sibling modules.
- **Pros**: Behaviour and exports stay; each part can be read alone.
- **Cons**: The closure state has to be typed and threaded through.

### Refactor 2: Smaller closures inside the same outer functions
- **Pros**: Smallest diff for complexity.
- **Why not chosen**: The enclosing functions stay over 80 lines.

### Refactor 3: Rewrite the adapter and runtime as classes
- **Pros**: State is explicit by construction.
- **Why not chosen**: A rewrite of timing-sensitive code, with far more behaviour risk and diff.

## Agreed Approach

Target A with the length limit included (both the user's choices), implemented by Refactor 1.

## Key Decisions

- General limits stay 15 and 80. After the change only complexity overrides remain, each at most 20.
- A function created by this change is at most 15, also in a file that keeps an override.
- No behaviour change: same exports, outputs, messages, exit codes and async ordering.
- One pull request, one commit per refactored file or file group.
- The three shipped tools get one patch version bump each.

## Open Questions

None.
