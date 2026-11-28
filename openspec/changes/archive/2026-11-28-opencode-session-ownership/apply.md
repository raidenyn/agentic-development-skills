# Apply notes

## Task 1: host facts (OpenCode 2.4.1, 2026-11-28)

Setup: one `opencode serve` (isolated config and data folders, cwd outside any checkout), scratch repos `A`, `B`, a linked worktree `A-wt` of `A`, and later `A/sub/deep` and `A/sub` opened as session folders. Each repo loads a throwaway probe plugin (a folder plugin: a `plugins` path must be a directory) that logs setups, hooks, events, `ctx.session.get` results and disposes. Prompts ran with `opencode run --server <url>` from each folder; one prompt started a `general` subagent.

| Question | Answer |
|---|---|
| One realm | Yes. Every instance runs in the server process (one pid), and `globalThis.__probeSetups` counted 1, 2, 3 … across all projects. |
| Instances per folder | OpenCode sets up one instance per **session folder**, lazily, at the first request for that folder. `A/sub/deep` and `A/sub` each got their own instance of A's plugin while A's instance stayed live (not disposed). This is the "plugin loaded twice" case: several live copies of one checkout, each with a different `ctx.location.directory`. |
| `ctx.location` | `{ directory, workspaceID, project }`; `directory` is the session folder the instance was set up for (for example `…/A/sub/deep`). |
| Hook routing | `execute.before`, `execute.after` and `session.prompt` of a session reached **only** the instance whose `ctx.location.directory` equals the session's folder, for every project, the worktree, the subfolders and the subagent. No hook fanned out. (`session.context`: see the second run.) |
| Event fan-out | Every live instance's stream received every session's events, across projects and within one checkout, including `session.execution.succeeded`. This is the bug: a turn end runs every instance's `turn.end` handlers. |
| Own-session record | `{ id, projectID, cost, tokens, time, location: { directory } }`, plus `parentID`, `agent`, `title`, `outcome` when they apply. **No top-level `directory`**: the folder is `location.directory`, the same string as the owning instance's `ctx.location.directory`. `projectID` was the same for A and B in this setup, so it does not separate checkouts. |
| Cross-project `get` | B's instance read A's session and got A's full record. D5 branch: "Returns the record". |
| "Not found" | An unknown id throws `Session.NotFoundError` (`name` and `String(error)`; own keys `_tag`, `sessionID`). Not used as an answer: the cross-project read works. |
| `get` at the first event | An own session's `get` at its first `session.prompt` and at its `session.created` returned the record every time (no "not found"). |
| Subagent | The child's record has `parentID` and the parent's `location.directory`; its hooks reached the parent's instance. |
| Event payloads with a folder | `session.created` data: `{ sessionID, projectID, location: { directory }, subpath, parentID?, slug, title?, agent?, version }`. `worktree.resolved` data: `{ projectID, directory, previous }`. Other session events carry only `sessionID`. |
| `session.created` of a subfolder session | A session started in `A/sub` while only A's instance was live: A's instance received its `session.created` with `location.directory` = `…/A/sub` (the session folder, not the project root) and `subpath: 'sub'` (relative to the project root). So the seed's folder is the session folder; `subpath` is not needed. |
| Live stream | An instance set up for a new folder missed that session's `session.created` (published before the setup), then received every later event of it (`session.execution.started` onward). |
| Reload | Editing a plugin file made OpenCode reload every instance whose file changed at the next request: for each, the old instance's `dispose` ran and its stream ended, then the new `setup` ran about 1 ms later. No overlap of two live instances of one folder was seen. |

### Second probe run (after review round 1)

Same isolated setup with a fresh repo `A`, its subfolder `A/sub` and a symlink `linkA → A`, the probe also hooking `session.context`:

| Question | Answer |
|---|---|
| `session.context` routing | Reached only the instance of the session's folder, like the other hooks. |
| Symlinked folder | `opencode run` from `linkA` created a session whose `location.directory` is `…/A` (resolved), served by A's instance; no instance for `linkA` was set up. |
| Continued session | Continuing the `A/sub` session (`opencode run -s <id>`) from folder `A` sent all its hooks to the `A/sub` instance; its record kept `A/sub`. Routing follows the stored folder. |
| Not probed | Whether OpenCode evicts idle instances. |

Decisions taken from these facts (design updated):

- D2 compares the session's folder with the instance's own folder (`ctx.location.directory`), not with the checkout root. That mirrors the host's own hook routing for the event stream, separates checkouts and worktrees, and also gives several live copies of one checkout one session each, so the D6 shared store and leader election are dropped.
- D1 reads `location.directory` (falling back to a top-level `directory`) and seeds the record from `session.created`, so a session whose creation an instance saw costs it no `get`.
- The git top-level rule, the nested-checkout rule and `realpathOrAncestor` are dropped: a folder that is not the instance's own is foreign. Folders are compared as resolved strings only, since the host resolves symlinks before it picks an instance.
- Because every hook of a session reaches only its folder's instance, a hook is evidence of ownership. It replaces fail-open when a record cannot be read (review round 1).
