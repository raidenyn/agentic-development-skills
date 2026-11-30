## MODIFIED Requirements

### Requirement: Decision policy file from the template

When `openspec/decision-policy.md` does not exist, onboard SHALL create it as a copy of the skill's
`references/decision-policy.md`. The template SHALL hold the rows of the RFC's policy template, including a
default "no row fits: ask" row and the row for procedural framework questions whose every option completes the
change, and SHALL NOT restate a step the schema holds. An existing policy file SHALL be kept. The template
SHALL say that a specific row wins over "An open design choice", and SHALL make a dependency that does the same
kind of work as a dependency already in `package.json` an ask, even when only the agent's own design names it.

#### Scenario: Fresh repository
- **WHEN** onboard passes its checks in a repository with no policy file
- **THEN** `openspec/decision-policy.md` equals the skill's template

#### Scenario: A dependency that duplicates one in use
- **WHEN** a change needs a color library while `picocolors` is already in `package.json`
- **THEN** the policy says to ask before adding it, even though the change's own design names the library

### Requirement: Reminder content

The Superspec reminder SHALL point to `openspec instructions <step> --change <name>`, to `finalize` in the
schema copy after archive, and to `openspec/decision-policy.md`, and SHALL NOT restate a schema or policy rule.
It SHALL say to read `openspec/decision-policy.md` in full before acting, and SHALL be delivered after each
`openspec instructions` command as well as at the step skills, because a delivered rule that does not say to
open the file leaves the policy unread. An existing reminder SHALL be kept.

#### Scenario: Reminder text
- **WHEN** the reminder is read
- **THEN** it names those three places, says to read the policy file in full, and restates no schema or policy rule (no description of what a step does)

#### Scenario: The policy is read before an artifact is written
- **WHEN** the reminder is delivered after `openspec instructions brainstorm`
- **THEN** the agent has been told to read `openspec/decision-policy.md` in full before it acts
