# hook-runtime

Owns the hook runtime tool (`src/hook-runtime/`), its skill, and the shared install, config and state code in `api/lib/`, which the build copies into every harness tool.
Other modules import only the files `offers.api` lists.

<!-- modules:generated -->
- Uses: `telemetry`
- External: none
- Offers api: `lib/config.mts`, `lib/handler.types.mts`, `lib/install.mts`, `lib/state.mts`, `lib/usage.mts`, `lib/usage.types.mts`
- Offers contracts: none
- Extension points: none
- Tools: `hook-runtime` (skill `harness-setup`)
- Specs: `agent-hook-runtime`, `codex-hook-adapter`, `harness-tool-install`
<!-- /modules:generated -->
