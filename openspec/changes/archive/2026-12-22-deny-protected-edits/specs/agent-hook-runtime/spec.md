## ADDED Requirements

### Requirement: OpenCode patch paths before the call
At `tool.before` of the native `patch` tool, the plugin SHALL set `files` to the paths named in the `*** Add File: `, `*** Update File: `, `*** Delete File: ` and `*** Move to: ` headers of `patchText`, resolved against the instance's folder, without repeats and without paths outside the repo. A `patchText` that is missing or has no such header SHALL give an empty `files`. At `tool.after`, `files` SHALL come from the result's metadata.

#### Scenario: Patch before it runs
- **WHEN** `execute.before` receives a `patch` call that updates `a.ts`, moves `b.ts` to `c.ts`, adds `d.ts` and deletes `e.ts`
- **THEN** the `tool.before` event's `files` is `["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"]`

#### Scenario: Patch in a subfolder session
- **WHEN** the instance for folder `A/sub` of checkout A receives a `patch` call that updates `x.ts`, before it runs
- **THEN** the tool event's `files` is `["sub/x.ts"]`

#### Scenario: Header text inside file content
- **WHEN** a patch adds the line `*** Delete File: x.ts` to `a.md`, or has it as an unchanged line of `a.md`
- **THEN** `files` is `["a.md"]`

## MODIFIED Requirements

### Requirement: Claude Code skips tool calls no handler needs
On a `PreToolUse`, `PostToolUse` or `PostToolUseFailure`, once the checkout is resolved and before any handler is loaded, `claude.mjs` SHALL read the lock and each locked tool's `tool.json`. When every tool with `"handler": true` has valid `tools` that exclude the call's kind, and, for a call that carries `skill`, also exclude `skill`, it SHALL load no handler, print nothing and exit 0. On any read or parse error it SHALL load handlers as before.

#### Scenario: Read with only the verify gate installed
- **WHEN** only the hook runtime and the verify gate (`"tools": ["shell", "edit"]`) are installed and `claude.mjs` receives a `PostToolUse` for `Read`
- **THEN** no handler is loaded and the output is empty

#### Scenario: Edit still reaches the gate
- **WHEN** the same repo receives a `PostToolUse` for `Edit`
- **THEN** the handlers are loaded and the verify gate runs on the edit

#### Scenario: A handler without a declaration
- **WHEN** another installed handler tool's `tool.json` has no `tools` key and a `PreToolUse` for `Read` arrives
- **THEN** the handlers are loaded and dispatched as before

#### Scenario: Unreadable metadata fails open
- **WHEN** a locked tool's `tool.json` is missing or is not valid JSON and a `PostToolUse` for `Read` arrives
- **THEN** the handlers are loaded and the existing `was not loaded` notice is reported

#### Scenario: Plain read with the rules handler installed
- **WHEN** the verify gate and hooked-rules (`"tools": ["shell", "edit", "skill", "other"]`) are installed and a `PostToolUse` for `Read` of `src/a.mts` arrives
- **THEN** no handler is loaded and the output is empty

#### Scenario: Skill file read with the rules handler installed
- **WHEN** the same repo receives a `PostToolUse` for `Read` of `skills/agent-harness-verify-gate/SKILL.md`
- **THEN** the handlers are loaded and hooked-rules receives the event with `skill: "agent-harness-verify-gate"`

#### Scenario: Agent call with the rules handler installed
- **WHEN** the verify gate and hooked-rules (`"tools": ["shell", "edit", "skill", "other"]`) are installed and a `PreToolUse` for `Agent` arrives
- **THEN** the handlers are loaded and hooked-rules receives the event with kind `other`
