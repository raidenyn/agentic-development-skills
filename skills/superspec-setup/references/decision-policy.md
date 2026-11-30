# Decision policy

This file is the single home for when to decide, ask or stop in this repository. Edit it to fit
the repository. When you ask, give the question, the options with their consequences and a
recommendation, then wait. "List in the PR" means record the call where the schema step says.

| Situation | Action |
|---|---|
| An open design choice; internal structure and names; wording no document fixes | Decide |
| An assumption contradicted by the code, with an obvious fix inside scope | Decide, list in the PR |
| A new dependency that the task or design names, or that replaces no library doing a similar job, maintained and at a current supported version | Decide, list in the PR |
| Any other new dependency | Ask |
| An unrelated failing check | Retry twice, then fix or report in the PR |
| A contract needs an additive extension | Decide, list in the PR |
| A contract's logic must change, or a change is not backward compatible | Stop; collect the evidence; propose a brainstorm |
| A write-access PR comment that reads two ways | Ask in the PR thread; continue with the rest |
| A procedural question from a framework skill whose every option completes the change | Take the option that continues the ship flow; list in the PR |
| No row fits | Ask |
