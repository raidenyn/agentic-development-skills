# skill-authoring

Owns the skill template, the convention checks in `api/` that every skill generator and validator shares, and the `skill-authoring` tool (`src/skill-authoring/`) and skill that run them in any repository. The tool reads frontmatter with its own narrow reader and uses only Node built-ins, so it runs from the skill's folder with nothing installed.

<!-- modules:generated -->
- Uses: none
- External: none
- Offers api: `lib/conventions.mts`, `lib/conventions.types.mts`, `lib/template.mts`
- Offers contracts: none
- Extension points: none
- Tools: `skill-authoring` (skill `skill-authoring`)
- Specs: `skill-authoring`
<!-- /modules:generated -->
