# hooked-rules

Owns the hooked-rules tool (`src/hooked-rules/`) and its skill.
It still holds stop code that belongs to `execution` and `superspec-guards`; `misplaced` in `module.json` lists each part.

<!-- modules:generated -->
- Uses: `hook-runtime`
- External: none
- Offers api: none
- Offers contracts: none
- Extension points:
  - `rules`: Hook-delivered rules a module ships: modules/<module>/rules/<name>.md is collected into the hooked-rules tool.
- Tools: `hooked-rules` (skill `agent-harness-hooked-rules`)
- Specs: `hooked-rules-delivery`
<!-- /modules:generated -->
