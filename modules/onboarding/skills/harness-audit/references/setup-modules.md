# Setup targets

The modules whose setup covers a part of a checklist item, and the onboarding skill that sets each up.
Offer only these targets, and only those that cover a TODO of the report: one target covers a part of an
item, and the rest of that TODO stays for the repository to do.

| Target              | Set up by         | Items and the part covered                                                                                                                                                                                                                           |
| ------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hook-runtime`      | `harness-setup`   | D2: runs hook handlers on each lifecycle event; I6: one set of handlers for every host                                                                                                                                                               |
| `verify-gate`       | `harness-setup`   | C1: the agent hooks run the repository's verify command on edits, ticked tasks and turn end (writing the command, pre-commit and CI stay with the repository); C5: tells the command which rung to run by trigger; D2: the turn-end gate             |
| `hooked-rules`      | `harness-setup`   | C15: delivers the notice of step 3; C16: the agent-side gate of step 1; D2: delivers a rule as a one-time denial before a matching command (it is no block list)                                                                                     |
| `instruction-files` | `harness-setup`   | A1: checks the root file's line cap and required lines; A2: checks that each listed folder has its file                                                                                                                                              |
| `telemetry`         | `harness-setup`   | H3: host and harness records to one receiver                                                                                                                                                                                                         |
| `commits`           | `harness-setup`   | none                                                                                                                                                                                                                                                 |
| Superspec           | `superspec-setup` | B1: one `openspec/` tree with one workflow, validated once at setup (the CI step stays with the repository); B2: tasks carry an independently verifiable outcome; B3: apply works test-first; B4: the ship flow archives the change before the merge |

B5, B6 and B7 have no target: `superspec-setup` sets up none of their parts.

`planning`, `execution`, `skill-authoring` and `superspec-guards` are not offered: no onboarding skill sets
them up (the guards come with `superspec-setup`).
