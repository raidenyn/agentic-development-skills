# rule-plugin-contract Specification

## Purpose

The contract between the rule engine and the installed tools that extend it: how the engine finds a plug-in, what a plug-in can offer (rule files, stops, proofs, a tool-call guard, a part of the session state), in which order the engine calls them, and how a plug-in tool is installed, updated and checked.

## Requirements

### Requirement: Finding plug-ins
A plug-in SHALL be an installed harness tool whose `tool.json` has `"plugin": 1`, the version of this contract. The engine SHALL take the tools of `.agents/harness/lock.json` in name order and load each one that has the key and whose files equal the lock; a `plugin.mjs`, when the tool has one, SHALL be imported and its default export used, and a tool without one SHALL only ship rules. It SHALL load the set, the texts of its rule files included, once per handler worker and keep it, so an update of a tool SHALL take effect at the next event on Claude Code, and on OpenCode after OpenCode is restarted; a new session alone does not load it. A plug-in that cannot be loaded (a file that differs, an unsupported version, an import that fails) SHALL be left out with an issue `<tool>: <reason>`, shown at session start and by the engine's `check`, and also, once per context, with the next prompt, call result or denial, so a session that was open when it broke is told. The report SHALL never take a denial away, and the denial of an edit of a protected path SHALL NOT carry it; the other plug-ins SHALL work.

#### Scenario: Two plug-ins and one is damaged
- **WHEN** `conductor-guards` and `superspec-guards` are installed and a file of the first was edited
- **THEN** the finalize stop still blocks, the conductor stop does not act, and the session-start report names `conductor-guards`

#### Scenario: A newer contract
- **WHEN** an installed tool has `"plugin": 2`
- **THEN** it is not loaded, and the issue names the tool and the version

#### Scenario: A plug-in that ships only rules
- **WHEN** `hooked-rules` is installed without a `plugin.mjs`
- **THEN** its rules can be enabled and nothing is imported from it

### Requirement: What a plug-in can offer
A plug-in SHALL be able to offer, besides its rules: stops, proofs, one guard and one slot of session data. The types and the shared helpers SHALL be in the engine's `api/`, and a plug-in SHALL import no other file of the engine. The engine SHALL name no module that uses it, and no stop, proof or rule of a plug-in, in its source, its own tests, its texts or its skill's rules about behavior; an example in the guide MAY. When two loaded plug-ins offer a stop or a proof of the same name, both SHALL be kept out of that name with an issue that names both tools.

#### Scenario: The engine stands alone
- **WHEN** the engine is installed with no plug-in
- **THEN** repository rules are delivered at skills and commands and gate commands, and `check` passes

#### Scenario: Two owners of one proof
- **WHEN** two loaded plug-ins offer the proof `head-review`
- **THEN** neither is called, the issue names both, and a rule that requires it denies its command

### Requirement: Order of guards, gates and delivery
At `tool.before` the engine SHALL call each plug-in's guard in tool name order; the first deny SHALL be returned at once, after the guards called before it undid what they recorded for this call and the later ones were told that it was denied. For a shell call that no guard denies, the gates SHALL follow, and a gate that denies SHALL make every guard undo its record of the call. At `tool.after` every guard SHALL be called whatever the outcome, before delivery, and a guard's notice SHALL be added to the delivered context. At a prompt, a turn end and a session start the guards SHALL be called first. A guard that throws SHALL count as giving no answer and SHALL NOT stop another plug-in.

#### Scenario: Foreground check before the child guard
- **WHEN** both guards are installed and a call breaks the rule of each
- **THEN** the deny is that of `conductor-guards`, and `superspec-guards` records no child for the call

#### Scenario: A gate denies a recorded start
- **WHEN** a guard recorded a shell call and a rule's gate then denies it
- **THEN** the record is gone before the deny is returned

#### Scenario: A guard throws
- **WHEN** the first plug-in's guard throws at `tool.before`
- **THEN** the second plug-in's guard and the gates still decide the call

### Requirement: Stops of plug-ins
At a root turn end with no background work the engine SHALL ask each stop that is switched on and that a valid enabled rule lists, in stop name order, whether it could block, without a lock. Only when one could, it SHALL take the session lock, ask those stops again with the fresh state and the records already made for them, and return one block: each part is the stop's line, a blank line and the texts of the rules that list it in name order, capped at 9000 bytes with the line counted. It SHALL add one record per part and return one release that removes exactly those records. A stop that throws SHALL let the turn end pass with the engine's failure notice.

#### Scenario: Nothing to say
- **WHEN** no stop could block
- **THEN** no lock is taken and nothing is written

#### Scenario: Two parts, one release
- **WHEN** two stops block one turn end and the runtime calls the release
- **THEN** both records are gone, and the next turn end blocks for both again

### Requirement: Session data of plug-ins
The session file SHALL hold the format version, the stop records and one slot per plug-in. A plug-in SHALL read and write only its own slot: a read without a lock, a write under the session lock, on the state read under that lock. A slot its plug-in cannot parse SHALL count as empty and SHALL be replaced by the next locked write, with the other slots and the records kept. The slot of a tool that is not loaded SHALL be kept as it is. A file that is not valid JSON or has invalid stop records SHALL be replaced whole. An event that would change no slot and no ledger entry SHALL take no lock, and one that would change only the ledger SHALL take only the ledger lock.

#### Scenario: One broken slot
- **WHEN** the slot of `superspec-guards` is not what the plug-in expects and a second plug-in has a valid slot
- **THEN** the next write of `superspec-guards` replaces its slot, and the second slot and the stop records are unchanged

#### Scenario: A plug-in is gone
- **WHEN** a session file has a slot of a tool that is no longer installed and another slot is written
- **THEN** the first slot is still in the file

#### Scenario: A rule is delivered while the session lock is held
- **WHEN** another dispatch holds the session lock and a skill event changes no slot
- **THEN** the rule is delivered and recorded in the ledger

### Requirement: Install, update and check of plug-ins
`install` and `update` of `hooked-rules`, `conductor-guards` and `superspec-guards` SHALL refuse, changing nothing, when `rule-engine` is not in the lock or is older than the version the plug-in needs; the message SHALL name `rule-engine`, that version and the `harness-setup` skill. Their `check` SHALL fail for the same reasons and when a copied file differs from the lock. A plug-in SHALL add no section to `.agents/harness.json` and SHALL write no host config. `commits` is a plug-in with its own settings section and its own commands (`commit-validation`), and this requirement does not hold for it.

#### Scenario: Engine missing
- **WHEN** `superspec-guards` `install` runs in a repository without `rule-engine`
- **THEN** it exits non-zero, names `rule-engine` and `harness-setup`, and no file has changed

#### Scenario: Engine removed later
- **WHEN** `rule-engine` is removed from the lock and `conductor-guards` `check` runs
- **THEN** it exits non-zero and names `rule-engine`

#### Scenario: Install with the engine
- **WHEN** `conductor-guards` `install` runs where the engine is installed
- **THEN** the tool folder and its lock entry exist, and `.agents/harness.json` and the host configs are unchanged
