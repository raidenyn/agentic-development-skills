# Feature RFC review checklist

Run this critically before the person sees the draft, and again before closing the decision. For each failed line, fix the draft or record the gap under open questions. Do not tick a line you did not actually check.

## Worth writing

- [ ] A trigger for an RFC holds, and the person agreed with the direction outline before the full draft was written.
- [ ] The main body is within the word cap. Detail that does not change a system-level decision is cut or moved to the appendix.

## Problem and context

- [ ] The problem is stated without the solution and traces back to users, money or reliability.
- [ ] "How it works today" covers the touched parts, with file paths, and nothing in it is guessed.
- [ ] Prior art was checked, and the reason each candidate falls short is written down.
- [ ] Goals are checkable with yes or no. Non-goals are real temptations.

## Evidence

- [ ] Every important number is labelled measured, derived, estimated or assumed, with source and time window.
- [ ] Nothing is invented. Each unverified claim is an open question.
- [ ] Every unknown a decision rests on was spiked before the design, and the findings are cited from that decision. An open question remains only for what cannot be known before the feature exists, and says why no spike could answer it. A risk the person chose to carry is recorded as their choice.

## Design

- [ ] Every change is marked NEW, CHANGED or REMOVED against today, in the table and the diagrams.
- [ ] Every NEW or CHANGED item names the milestone that delivers it.
- [ ] Every milestone has at least one row in "What changes", also when its work is not code (documents, agent skills, operations). A milestone without a row has nothing the breakdown can assign its tasks to.
- [ ] Wherever a contract, a decision or a "What changes" row says "all", "every" or "each", the items are listed, or the rule that picks them is stated so that the code answers it without judgement.
- [ ] At least two real options plus doing nothing are compared on the same criteria, with the deciding trade-off in prose. If there is honestly only one credible option, the draft says so and why, and compares it with doing nothing.
- [ ] Drawbacks and hard-to-reverse steps are explicit.
- [ ] A decision that holds only while nobody does something (no release between two milestones, no caller of an old interface) names what enforces that, or lists it as a risk with its trigger.
- [ ] Security, failure behavior, observability, migration and rollback, and cost each have a line or a reasoned "not applicable".
- [ ] No pasted schemas or code. A shape appears only as a marked illustration. No implementation steps.
- [ ] Nothing in the draft fixes detail the direction does not need: for each sentence, if the implementation did it differently, the person would have to be asked.
- [ ] No condition or check is written as a gate on a milestone unless the person asked for it as a hard requirement.
- [ ] Owners of code or services this depends on know about the change, or asking them is an open question.

## Contracts and milestones

- [ ] Everything shared by two or more milestones is a named contract with its purpose, producer, consumers and what the consumers rely on. Each thing they rely on is a sentence a test could check, and there are few of them.
- [ ] "Left to implementation" names what the RFC deliberately does not decide, the detail of every contract included.
- [ ] Each milestone ships on its own and leaves the main branch working.
- [ ] Each milestone's outcome can be shown working. None is a layer on its own ("the schema", "the API").
- [ ] The first milestone is the thinnest end-to-end path. Riskier milestones come before safer ones, and parallel milestones are marked. No milestone exists to answer a question a spike could have answered.
- [ ] Shared contracts and the data model land inside the first milestone that uses them.
- [ ] No milestone consumes a contract before an earlier one produces it. Each contract has exactly one producer.
- [ ] The milestone table holds no individual tasks.

## Decisions

- [ ] Every decision and open question is marked "needs your call" or "routine".
- [ ] Each "needs your call" point has a recommendation with its reason, the strongest alternative, and the cost of changing later.
- [ ] Each "routine" point names its source.
- [ ] No hard-to-reverse step, contract or assumption is marked routine.
- [ ] Every contract appears in the decision list.
- [ ] The decision list comes after the design, and the summary states how many points need the decider's call.

## Readability

- [ ] A reader outside the work can explain the problem back from the summary and context alone.
- [ ] Terms are defined on first use, and each concept has one name.
- [ ] Sections lead with their point. Reasoning is prose, not bullet fragments.
- [ ] Diagrams are Mermaid, each with a title, a legend and labelled lines, within the size setting. They render, or the person was told they were not rendered.

## After review

- [ ] Every settled point is folded into the body or the abandoned ideas, with the person's reason next to the decision.
- [ ] Before Accepted: every decision is agreed, no spike is still running, and no blocking open question remains.
- [ ] The review log has an entry for each round.
- [ ] Header status, decider and dates are current. On a decision, the outcome section is filled in.
- [ ] On acceptance: the feature folder is in the archive (the archive folder setting) under `YYYY-MM-<feature-name>`, no link into or out of it is broken, and this RFC and every record it replaces link to each other. A rejected or withdrawn RFC is not archived and not merged.
