# Decision policy

This file is the single home for when to decide, ask or stop in this repository. Edit it to fit
the repository. When you ask, give the question, the options with their consequences and a
recommendation, then wait. "List in the PR" means record the call where the schema step says.
A specific row wins over "An open design choice": that row covers only a choice no other row names.

| Situation | Action |
|---|---|
| An open design choice that adds no dependency; internal structure and names; wording no document fixes | Decide |
| An assumption contradicted by the code, with an obvious fix inside scope | Decide, list in the PR |
| A new dependency that the change's input names, is maintained at a current supported version, and does a kind of work no dependency in `package.json` already does | Decide, list in the PR |
| Any other new dependency, including one that does the same kind of work as a dependency already in `package.json` (even if this change would use it differently), or that only your own design names | Ask |
| An unrelated failing check | Retry twice, then fix or report in the PR |
| A contract needs an additive extension | Decide, list in the PR |
| A contract's logic must change, or a change is not backward compatible | Stop; collect the evidence; propose a brainstorm |
| A write-access PR comment that reads two ways | Ask in the PR thread; continue with the rest |
| A procedural question from a framework skill whose every option completes the change | Take the option that continues the ship flow; list in the PR |
| No row fits | Ask |
