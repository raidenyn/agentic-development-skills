---
pointer: "After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not."
skills: ["openspec-apply-change", "openspec-verify-change", "openspec-archive-change"]
stops: ["superspec-finalize-pending"]
---

After the last apply task, run `openspec-verify-change`, then the finalize artifact
(`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the
user said to stop.
