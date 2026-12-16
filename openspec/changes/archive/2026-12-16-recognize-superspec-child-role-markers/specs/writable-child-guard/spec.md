## ADDED Requirements

### Requirement: Child roles: Superspec role marker
A subagent-tool start on Claude Code or OpenCode SHALL take its role from the first non-whitespace line of the call's `prompt` input when that line, trailing whitespace removed, is exactly `<!-- superspec:child-role=reviewer-docs -->` or `<!-- superspec:child-role=reviewer-implementation -->` (role `review`) or `<!-- superspec:child-role=writer -->` (role `writer`). The marker SHALL win over the host's agent rules. Any other first line, and a missing or non-string `prompt`, SHALL leave the call to those rules. A marker SHALL NOT change which calls start a child, the role of a shell call or the recorded role of a continued child.

#### Scenario: Marked review on Claude Code
- **WHEN** a Claude Code `Agent` call has `subagent_type: "general-purpose"` and a prompt whose first line is the `reviewer-docs` or `reviewer-implementation` marker
- **THEN** its role is `review`

#### Scenario: Marked review on OpenCode
- **WHEN** an OpenCode `subagent` call has `agent: "general"` and a prompt whose first line is a reviewer marker
- **THEN** its role is `review`

#### Scenario: Marked writer on a search agent
- **WHEN** a call whose agent is a search by the host rules has a prompt starting with the `writer` marker
- **THEN** its role is `writer`

#### Scenario: Blank lines and CRLF before and after the marker
- **WHEN** a prompt is blank lines, then a reviewer marker ending in a carriage return
- **THEN** its role is `review`

#### Scenario: Marker quoted later
- **WHEN** a prompt's first non-whitespace line is other text and a later line is a reviewer marker
- **THEN** the call is classified by the host's agent rules

#### Scenario: Inexact marker
- **WHEN** the first line names another role, or has text before or after the marker
- **THEN** the call is classified by the host's agent rules

#### Scenario: Continued child keeps its role
- **WHEN** an OpenCode `subagent` call names the `sessionID` of a known `writer` child and its prompt starts with a reviewer marker
- **THEN** its role is `writer`

#### Scenario: Unknown OpenCode session takes the marker
- **WHEN** an OpenCode `subagent` call names a `sessionID` the session does not know and its prompt starts with a reviewer marker
- **THEN** its role is `review`

#### Scenario: Marked review on a search agent
- **WHEN** a call whose agent is a search by the host rules has a prompt starting with a reviewer marker
- **THEN** its role is `review`

#### Scenario: No prompt
- **WHEN** a subagent-tool start has no `prompt` input, or one that is not a string
- **THEN** the call is classified by the host's agent rules

## MODIFIED Requirements

### Requirement: Child roles: Claude Code subagents
A Claude Code subagent-tool start whose prompt's first non-whitespace line is none of the three role marker lines of "Child roles: Superspec role marker" SHALL be a `search` when its type is `Explore`, `Plan`, `claude-code-guide` or `web-fetch`, or when its agent file (`<repo root>/.claude/agents/<type>.md`, else `~/.claude/agents/<type>.md`) has a frontmatter `tools` list naming none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, or a `disallowedTools` list naming all four. Every other unmarked start, a fork, a plugin type, a missing type and a definition that cannot be read SHALL be a `writer`.

#### Scenario: Explore is a search
- **WHEN** a Claude Code `Agent` call has `subagent_type: "Explore"`
- **THEN** its role is `search`

#### Scenario: General-purpose agent is a writer
- **WHEN** a Claude Code `Agent` call has `subagent_type: "general-purpose"`
- **THEN** its role is `writer`

#### Scenario: Agent file without edit tools
- **WHEN** `.claude/agents/reader.md` lists `tools: Read, Grep, Glob, Bash` and an `Agent` call names type `reader`
- **THEN** its role is `search`

### Requirement: Child roles: OpenCode subagents
An OpenCode subagent-tool start whose prompt's first non-whitespace line is none of the three role marker lines of "Child roles: Superspec role marker" SHALL be a `search` when its agent is `explore`, or is defined in `<repo root>/opencode.json[c]`, `<repo root>/.opencode/agent/<name>.md` or `<repo root>/.opencode/agents/<name>.md`, else the same under `~/.config/opencode/`, with `permission.edit: "deny"` or `tools` setting `edit`, `write` and `patch` to `false`. Every other unmarked OpenCode subagent-tool start SHALL be a `writer`.

#### Scenario: OpenCode explore is a search
- **WHEN** an OpenCode `subagent` call has `agent: "explore"`
- **THEN** its role is `search`

#### Scenario: OpenCode general agent is a writer
- **WHEN** an OpenCode `subagent` call has `agent: "general"` and no definition denies edits
- **THEN** its role is `writer`
