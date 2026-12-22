# rule-engine

Owns the rule-engine tool (`src/rule-engine/`), which delivers repository rules through agent hooks and drives the guards that plug-in tools bring, and the shared helpers in `api/`.
It still holds the conductor guards, in `src/rule-engine/plugins/` and `lib/`, until they move to `execution`.

<!-- modules:generated -->
- Uses: `hook-runtime`
- External: none
- Offers api: `lib/clock.types.mts`, `lib/git-layout.mts`, `lib/mask.mts`, `lib/mask.types.mts`, `lib/plugin-cli.mts`, `lib/plugin-cli.types.mts`, `lib/plugin.types.mts`, `lib/prompt.mts`
- Offers contracts: none
- Extension points:
  - `plugins`: A module's tool with `"plugin"` in its tool.json ships rules and guards that the engine loads at run time.
- Tools: `rule-engine` (skill `harness-setup`)
- Specs: `hooked-rules-delivery`, `rule-plugin-contract`
<!-- /modules:generated -->
