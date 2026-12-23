# Retrospective

**Wins**
- The first look at the write order showed that the task key had also protected repair from releasing an issue a person took on with the agent's account. The new order (assign, "Attempt", Status) keeps that protection without a marker.
- Running the onboarding's documented commands as tests, and once against a real board, checked the GraphQL and the jq before anyone relied on them.

**Misses**
- `gh project list` leaves closed boards out of the list and still counts them. The made-up answer in the test did not, so only the reviewer, who asked the real `gh`, found it.
- The first plan of the onboarding judged the items that start by the agreed skills only, although the list is shown before anything is agreed.

**Plan deviations**
- `# onboard:will-start` prints `released` for an item that this run's Phase or skill line sets free, so an active board can list just those.
- 6.2 and 6.3 were committed together: the read of the board's items replaces the one the keys used.

**Skill/workflow compliance**
- Executor 2b without a ledger file; the rounds of the whole-branch review are listed in `brainstorm.md`.

**Promote candidates**
- A made-up answer of an outside tool in a test is taken from a real answer of that tool.
