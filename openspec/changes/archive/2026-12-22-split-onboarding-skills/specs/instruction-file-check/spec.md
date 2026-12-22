## MODIFIED Requirements

### Requirement: Skill with onboarding guidance
The skill `agent-harness-instruction-files` SHALL document the settings, the `lint` command and its output, and SHALL have the warning to read a checkout's `.agents/harness.json` and `.agents/harness/` before starting an agent in an untrusted clone, and no Onboard, Update or Remove section. `harness-setup`'s `references/instruction-files.md` SHALL have the Onboard (install, choose the settings, add `check` and `lint` to CI, run `lint`), Update (run `update`, review the diff, run `check` and `lint`) and Remove sections.

#### Scenario: Sections present
- **WHEN** the skill's `SKILL.md` and `harness-setup`'s `references/instruction-files.md` are read
- **THEN** the first has the settings, the `lint` output and the untrusted-checkout warning and none of the Onboard, Update and Remove sections, and the second has those three
