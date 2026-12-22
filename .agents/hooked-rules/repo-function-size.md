---
pointer: "Functions have lint-enforced complexity and length limits: write small single-purpose functions, never suppress or raise a limit"
skills: ["openspec-apply-change"]
---

Each module's linter fails a function that is too complex or too long. The limits are set here:

| Path                             | Linter config |
| -------------------------------- | ------------- |
| `modules/`, `scripts/`, `tests/` | `biome.json`  |

- Write small functions from the start: one responsibility, early returns, at most about three levels of
  nesting, a named helper for a nested branch.
- Never suppress these checks or raise a limit. A file with its own higher limit is legacy code: lower
  that limit when you simplify the file.
- Do not split a file only to make it shorter.
