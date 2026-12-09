## ADDED Requirements

### Requirement: OpenCode install section says when a release is picked up
The README section "OpenCode (updates automatically)" SHALL name the OpenCode event that refreshes the cached skill catalog to a new release, and the statement MUST match the evidence file `opencode-refresh.md` recorded by the change `readme-opencode-catalog-refresh` (archived under `openspec/changes/archive/`), which records each event tried with its commands and the cached `.opencode-version` before and after.

#### Scenario: A reader learns when a new release arrives
- **WHEN** a reader follows the OpenCode install section after a new release is published
- **THEN** the section names the event that refreshes the cached catalog, as shown by the recorded evidence

#### Scenario: A config reload that does not refetch is not promised
- **WHEN** the recorded evidence shows a config reload with no folder open leaving `.opencode-version` unchanged
- **THEN** the section does not say that a config reload with no folder open picks up a new release

### Requirement: OpenCode install section shows how to check the cached release
The README section "OpenCode (updates automatically)" SHALL give a command that prints the release OpenCode has cached for the catalog, read from the `.opencode-version` file under OpenCode's cache folder, and SHALL say how to find that folder when it is not the default (`opencode debug paths`).

#### Scenario: A reader checks the cached release
- **WHEN** a reader with the default cache folder runs the command from the section
- **THEN** it prints the cached release, such as `1.5.0`, on a line of its own

#### Scenario: A reader with a different cache folder
- **WHEN** OpenCode's cache folder is not `~/.cache/opencode`
- **THEN** the section points the reader to `opencode debug paths` to find it
