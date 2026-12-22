# superspec-guards

Owns the guards of the Superspec workflow: the `superspec-guards` tool (`src/superspec-guards/`), which `rule-engine` loads as a plug-in with its OpenSpec stop reminder and writable-child guard, and the `superspec-finalize` rule in `rules/`. It has no skill of its own.

<!-- modules:generated -->
- Uses: `rule-engine`, `hook-runtime`
- External: none
- Offers api: `lib/child-tool.mts`
- Offers contracts: none
- Extension points: none
- Tools: `superspec-guards` (skill `harness-setup`)
- Specs: `openspec-stop-reminder`, `writable-child-guard`
<!-- /modules:generated -->
