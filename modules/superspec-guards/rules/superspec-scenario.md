---
pointer: "A test that names an OpenSpec scenario changes together with that scenario, or the owner rules which one holds"
skills: ["openspec-apply-change"]
stops: ["superspec-scenario-unchanged"]
---

A test names an OpenSpec scenario when its title is the scenario's name, alone or followed by `: ` and a
detail, when its function name has the same words, or when a comment `Scenario: <name>` stands above it.
Name a new test after the scenario it proves.

When you change such a test and the behaviour it checks changes with it, update the scenario in the same
commit. When the scenario is right and the test may be wrong, ask the owner which one holds. When only
the form of the test changed, the scenario stays: say so where the change is described.
