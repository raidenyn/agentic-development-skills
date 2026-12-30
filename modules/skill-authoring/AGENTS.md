# skill-authoring

Owns the skill template, the frontmatter reader and the convention checks in `api/` that every skill generator and validator shares, and the `skill-authoring` tool (`src/skill-authoring/`) and skill that run them in any repository and scan skills for security risks. The scan's rules live in the tool and hold a RegExp construct inside each text they look for, so that the tool passes its own scan. The reader is narrow and never guesses, and the tool uses only Node built-ins, so it runs from the skill's folder with nothing installed.
This repository's own `node scripts/skills.mts new` and `validate` import the same `api/`, so its skills are generated and checked by the rules this module publishes.

<!-- modules:generated -->
- Uses: none
- External: none
- Offers api: `lib/conventions.mts`, `lib/conventions.types.mts`, `lib/frontmatter.mts`, `lib/frontmatter.types.mts`, `lib/template.mts`
- Offers contracts: none
- Extension points: none
- Tools: `skill-authoring` (skill `skill-authoring`)
- Specs: `skill-authoring`
<!-- /modules:generated -->
