# commits

Owns the commits tool (`src/commits/`) and the `agent-harness-commits` skill: the commit-msg hook and the pull request title check.
Its `rules/` ships the Conventional Commits rule that the rule engine delivers before a commit or pull request title.

<!-- modules:generated -->
- Uses: `rule-engine`, `hook-runtime`
- External: none
- Offers api: none
- Offers contracts: none
- Extension points: none
- Tools: `commits` (skill `harness-setup`)
- Specs: `commit-validation`
<!-- /modules:generated -->
