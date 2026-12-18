# Move record

Entries: time (UTC), step, what was done, the read that proves it. Hook URL tokens are written `<redacted>`.

## 4.1 Survey and install (2026-12-18)

- 16:50 PR `raidenyn-shadow/conductor-workflow-scratch#26` approved and merged by the owner. Its issue #25 is closed.
- 17:2x Pilot run `aad069adb1ddbaa0777e670f9204d6d6` (`#25 attempt 1`, retired version 3) kept waiting on `care-220-wait`. A wake with `{}` was delivered and changed nothing. On the owner's word the agent cancelled it with `t3 workflow cancel`; the list of unfinished runs was then empty.
- Its claim entry `project-conductor/claim/aad069ad…` (task #25 closed, PR merged) blocked the install. Its value was saved in the session scratchpad, then the key was deleted; the install then took.
- `cli.mjs install --project /home/dev/repos/agentic-development-skills`: `installed 77 files`.
- 17:34 `t3.service` restarted by the agent on the owner's word. `cli.mjs check` prints nothing and exits 0 afterwards.
- `cli.mjs smoke --board https://github.com/users/raidenyn-shadow/projects/6`: `settings: ok`, `store: ok`, `turn: ok`, `same thread: ok`; exit 0. This proves the third workflow is installed and runs.
- Board readmes read: #5 and #6 of `raidenyn` still name an old thread id and hold no `model.switch` line (the new conductor needs one: an owner choice at their move). The scratch board already names `server:ae4a4ef3-…` and holds `model.switch`.
- Secret file: `regular file 1001 600`; store entry `project-conductor/webhook/origin` is set.
