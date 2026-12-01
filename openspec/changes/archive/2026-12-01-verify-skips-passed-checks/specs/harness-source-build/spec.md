## ADDED Requirements

### Requirement: Formatting is cached
`scripts/build.mts` SHALL cache each module's Biome output under `node_modules/.cache/build-format`, keyed by the module's stripped and rewritten text, the path Biome is given, the contents of `biome.json`, the installed Biome version and the Biome binary's size and modification time. A cache entry that cannot be read SHALL be treated as a miss, and a cache that cannot be written SHALL NOT fail the build.

#### Scenario: A warm build check
- **WHEN** `node scripts/build.mts --check` runs twice on an unchanged tree
- **THEN** the second run starts no Biome process

#### Scenario: A changed Biome config
- **WHEN** `biome.json` changes between two builds
- **THEN** the second build formats every module again
