## MODIFIED Requirements

### Requirement: Install a named release
`node scripts/harness-pin.mts <version>` SHALL install the tools of the published release `<version>` into this repository. A release is one that has both the release tag `v<version>` and the built tag `dist-v<version>` in the local git repository; the command SHALL refuse a version that lacks either, naming the missing tag and `git fetch --tags`. It SHALL require a working tree with no uncommitted change and no untracked file. It SHALL note the commit the working tree is on when it starts and do the whole update in a temporary checkout of that commit outside the working tree: extract the built tools of `dist-v<version>` to a temporary folder, run each built tool's own `update` with the temporary checkout as the target, for every tool `.agents/harness/lock.json` lists, `hook-runtime` first and `rule-engine` second, and write the release record there (Requirement: Release record). Only when every step has passed SHALL it copy the files that differ in the temporary checkout into the working tree, and delete there the files the update deleted and the folders that leaves empty, after checking that the working tree is still on the commit it started from and that each of those paths still equals that commit's. It SHALL remove the temporary checkout and folder in every case.

It SHALL exit non-zero without writing to the working tree when `<version>` is not `major.minor.patch`, when the working tree is not clean, when the release lacks a tool the lock lists (naming the tool), when an installed tool's `check` fails before the first update (printing that tool's messages), when an update or the record fails (also when an installed tool of the release needs a tool the lock does not list), when the working tree moved to another commit while it ran, and when a path it would write changed in the working tree while it ran (naming the path). It SHALL never restore, reset or clean the working tree, so a file another program writes during the run is never touched. A copy that is missing or damaged SHALL be restored before a pin from a commit where its `check` passes (for example `git checkout origin/main -- .agents/harness`); the refusal SHALL say so.

#### Scenario: A newer release
- **WHEN** a fixture repository has the tools of `0.1.0` installed and the tags `v0.2.0` and `dist-v0.2.0`, and `harness-pin 0.2.0` runs
- **THEN** every installed tool folder equals the tag's built tool byte for byte, each tool's `check` passes, and the release record names `0.2.0`

#### Scenario: A folder the release no longer has
- **WHEN** an installed tool has a folder the release's tool lacks and `harness-pin 0.2.0` runs
- **THEN** the folder is gone from the working tree

#### Scenario: A tag that does not exist
- **WHEN** `harness-pin 9.9.9` runs and no tag `dist-v9.9.9` exists
- **THEN** it exits non-zero, names `dist-v9.9.9` and `git fetch --tags`, and `git status` shows no change

#### Scenario: A built tag without its release tag
- **WHEN** `dist-v0.3.0` exists, `v0.3.0` does not, and `harness-pin 0.3.0` runs
- **THEN** it exits non-zero, names `v0.3.0`, and changes no file

#### Scenario: An edited copy
- **WHEN** a file under `.agents/harness/verify-gate/` was edited and committed, and `harness-pin 0.2.0` runs
- **THEN** it exits non-zero with the `verify-gate` check's message and the hint to restore the copy from a commit where its check passes, and no file has changed; after `git checkout <that commit> -- .agents/harness` and a commit of the restored copy, the check passes and the pin succeeds

#### Scenario: A release without an installed tool
- **WHEN** the lock lists `commits` and the release's built skills hold no `commits` tool
- **THEN** it exits non-zero, names `commits`, and changes no file

#### Scenario: An update fails part way
- **WHEN** the update of the second tool fails after the first tool and a host configuration file were updated in the temporary checkout, and meanwhile another program added one file to the working tree and edited another
- **THEN** it exits non-zero, names the tool that failed, and the working tree holds exactly those two changes

#### Scenario: A commit made during the pin
- **WHEN** another program commits a change to `opencode.json` in the working tree while the updates run
- **THEN** the pin exits non-zero, says the working tree moved, and copies nothing

#### Scenario: A working tree with changes
- **WHEN** a tracked file has an uncommitted change and `harness-pin 0.2.0` runs
- **THEN** it exits non-zero, says the working tree must be clean, and changes no file

#### Scenario: A release that needs the rule engine
- **WHEN** the lock lists `hooked-rules` 0.17.0 and no `rule-engine`, and `harness-pin` runs for a release whose `hooked-rules` needs the engine
- **THEN** it exits non-zero, prints that tool's message that names `rule-engine` and `harness-setup`, and the working tree has not changed
