---
name: feature-rfc
description: Use when a feature is too big or too risky for a single change and needs a system-level design approved first, or when asked to write or review a feature RFC or feature design doc, or to change a design that is already accepted. Covers milestones and shared contracts, settled before the work is split into tasks, OpenSpec changes and PRs. Not for the proposal or design of a single change.
license: MIT
---

# Feature RFC

A feature RFC is the system-level design for one feature, written before any implementation change. A feature spans several milestones. The RFC is where a person reads the whole design, discusses it with you and approves its direction. After that, the feature is built milestone by milestone, and each PR gets its own small spec (for example an OpenSpec change), where the detail is decided.

Your job is to produce a document the person can read quickly, understand, and argue with. You research, draft and critique. The person decides.

## Ground rules

These hold in every step.

- **The person owns the decisions.** Nothing you write counts as approved until they say so. You are never the decider.
- **Never invent facts.** Every claim about the system comes from code, specs, docs or data you actually read, with a file path or link. Anything you could not verify is labelled as an assumption and listed under open questions.
- **The RFC file is the single record.** Review can happen in chat, pull request comments, inline comments or a mix. Whatever the channel, bring the outcome into the file. Nothing counts as decided until it is there.
- **Direction, not detail.** The RFC is approved before the code exists, so it fixes only what must hold whatever the code turns out to need: the problem, the approach, the boundaries between parts, what works after each milestone, the hard-to-reverse choices, and what each shared contract is for. Everything more specific is shown as an illustration and says so. Test each sentence: if the implementation did this differently, would the person have to be asked? If not, it is detail. Leave it out or mark it as an example.
- **Short beats complete.** You can produce length for free, so length proves nothing. Cut anything that does not change a system-level decision.
- **English by default.** Write in another language only when the person explicitly asks.

## Settings

The values below are defaults. If `openspec/design/README.md` (or the README of the design folder the repo uses) has a "Settings" section, a table with the same setting names, its values win. The person can also override any of them in the request.

| Setting                 | Default                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Main body word cap      | 2,500 words                                                                                                                      |
| Main body target        | 1,500 to 2,000 words                                                                                                             |
| Inline spike budget     | a handful of tool calls, at most about 20% of the session's context. Stop sooner if it starts crowding out the design discussion |
| Standalone spike budget | one separate session, 1 to 2 hours of run time, or the cost cap the person sets                                                  |
| Diagram size            | about 12 nodes                                                                                                                   |
| Milestone size          | a few PRs, often one to three                                                                                                    |
| Archive folder          | `archive/` inside the design folder, one folder per feature named `YYYY-MM-<feature-name>`                                       |
| Document language       | English                                                                                                                          |

The main body runs from Summary through Open questions. Code and Mermaid blocks, Decision outcome, Review log and Appendix do not count. If the body cannot fit under the cap after cutting, tell the person the feature is probably two features, each with its own RFC.

## Where files live

Design records sit together, grouped by feature. An RFC under discussion is in the design folder, on its own branch. An accepted one is in the archive, on the main branch:

```
openspec/design/<feature-name>/rfc-<title>.md       open: Draft or In review, on the RFC's branch only

openspec/design/archive/YYYY-MM-<feature-name>/     accepted: the whole feature folder, moved once
  rfc-<title>.md                                    text no longer changed
  adr-<title>.md                                    added later, one file per decision record
```

- If the repo has no `openspec/` folder, look for an existing design-records folder and follow it, with an `archive/` folder inside it. If there is none, ask where to put the RFC.
- If the repo already keeps accepted design records somewhere else, that place is the archive: follow it, and write it as the archive folder setting so that later sessions find it. Wherever this skill says `openspec/design/archive/YYYY-MM-<feature-name>/`, the setting applies.
- Use short descriptive names, not numbers.
- Draft and review on a branch, usually with a pull request. Do not merge an RFC that is not accepted: the main branch holds only accepted RFCs, already archived. A rejected or withdrawn RFC stays on its branch and is never merged.
- The folder moves exactly once, when the person accepts the RFC (step 8). `YYYY-MM` is the month of the acceptance. After the move the path never changes, so links from tasks, changes and other records stay valid.
- The text of an archived RFC is never reworded. A direction that must change gets a new RFC (step 9), and the obsolete RFC is edited only to link to the one that replaces it.
- A decision record not tied to a feature goes in a folder named after the area it affects, for example `openspec/design/billing/`, and stays there.

## Procedure

### 1. Decide whether an RFC is warranted

Write an RFC when the feature needs more than one change or PR, or when one of these holds: a step is hard to reverse, the change crosses a module or team boundary, it changes persistent data or a public contract, it adds a significant dependency, several reasonable options exist, or the direction is contested.

Then try to describe two genuinely different ways to solve the problem, two sentences each. If there is no credible second option and the work fits one change, skip the RFC and go straight to the change. If you cannot write even the first, the problem is not understood yet, so ask.

Tell the person which trigger fired, roughly how many changes and milestones you expect, and what you recommend: a single change, a decision record only, or a feature RFC. They decide. Using an agent is not by itself a reason to write an RFC.

### 2. Ground yourself

Read before you ask, and ask before you write.

- **Read the repo:** the code the feature touches, existing specs, earlier RFCs and decision records, related issues. Note file paths as you go.
- **Find prior art:** code, libraries or earlier designs that nearly solve the problem. Record why each is not enough, even when it seems obvious.
- **State the problem without a solution:** what is wrong, who or what is affected, the measurable impact, and the decision that must be made. Keep asking "why" until you reach users, money or reliability. If the person gave only a solution ("add a cache"), ask for the problem first.
- **Ask the person for what the repo cannot tell you:** the business goal, constraints, deadlines, who decides, which options are already ruled out. Drafts are weakest on business context and real numbers, so do not guess these.

### 3. Resolve the unknowns before you design

A design that rests on a guess has to be redone when the guess fails, and by then tasks are built on it. So the unknowns are answered now, before a direction is proposed.

List every unknown that a decision would rest on: "will this library handle our case?", "is it fast enough?", "can the two services share this store?". Answer each with a spike, in place. A spike starts with written questions and a stop condition, and ends with findings: what was tested, what was not, the results, and a link to the throwaway code. Touch nothing outside a scratch area.

- **Inline spike.** A question you can answer in this session: read library source, run a short script, measure one thing. Stay inside the inline budget.
- **Standalone spike.** A question that needs more room: a small prototype, a benchmark. Start a separate session for it at once, inside the standalone budget, and go on with the parts of the grounding that do not depend on it. The design waits for its findings.

Report every spike you ran. Put the findings in the Appendix and cite them from the decisions they affect.

**When a spike would be huge.** If answering an unknown would pass the standalone budget, need other people, or need an environment you cannot reach, do not start it, and do not write it down as work for a milestone. Stop and work it out with the person. Bring the unknown, why it matters to the design, what a spike would cost, and the ways out you see:

- a narrower question that a small spike can answer;
- a design that does not depend on the answer;
- leaving that part out of this feature;
- running the experiment as its own piece of work first, with the RFC waiting for it;
- going ahead with the unknown as a named risk, with what happens if it turns out badly.

They choose. Only the last choice leaves an unknown in the RFC, and it is recorded as theirs.

An unknown can also surface while drafting or in review. It is handled the same way, then, before the decision it affects is agreed.

### 4. Check the direction before drafting

Show the person a one-screen outline first: the problem in a few sentences, what the spikes found, the options you see, the direction you recommend, the rough milestones, and the points you expect to need their call. Write the full document only after they agree with the direction. When they agree, create the RFC file with status Draft and record the agreed direction, with their reason, as the first review log entry.

This costs them a minute. A full draft in the wrong direction costs them a full read.

### 5. Draft the RFC

Use [references/rfc-template.md](references/rfc-template.md). It gives the section order and what each section holds. The ideas that matter most:

- **Context before decisions.** The reader gets the problem, how it works today and what changes before being asked to approve anything. The list of decisions to approve comes after the design, not before it.
- **Show changes against today.** Describe how the touched parts work now, then mark every difference as `NEW`, `CHANGED` or `REMOVED` in tables and diagrams.
- **Name the shared contracts and what they are for.** Anything two or more milestones depend on (an interface, event, data model, error model, naming, configuration) gets a name in the RFC, with its purpose, its producer and consumers, and what the consumers rely on: the few properties that must hold for the milestones to fit together. A shape may be sketched to make the idea concrete, marked as an illustration. The milestone that produces the contract decides its exact fields, names and error cases with the code open, and may extend it. Anything one piece of work owns alone is left to implementation, and the RFC says so.
- **Plan milestones, not tasks.** Each milestone is a shippable increment that leaves the main branch working, with an outcome that can be shown working: a behavior, not a layer. "All the data model" or "the backend" is not a milestone. The first milestone is the thinnest end-to-end path through the parts the feature touches. Aim for the milestone size setting. A much larger one is probably two. Task breakdown happens later, one milestone at a time (the `milestone-breakdown` skill covers it).
- **Mark what needs the person's call.** Sort every decision and open question into "needs your call" or "routine". This is how the person knows where to spend attention.

**Needs your call** covers business and scope trade-offs, hard-to-reverse steps, cost you cannot judge, ownership impact, security and data risk, taste, and any gap you filled with an assumption. Each carries your recommendation with its reason, the strongest alternative, and what it would cost to change later. **Routine** covers choices that follow from the code, a spec or an agreed decision, and each names its source. A hard-to-reverse step, what a contract's consumers rely on, or an unverified assumption is never routine. When unsure, mark it "needs your call".

#### Writing rules

- Write for a competent engineer who does not know this codebase's names, history or acronyms. Define terms on first use and use one name per concept.
- Lead with the point: the document, each section and each paragraph start with their conclusion.
- Use prose for reasoning, because bullets let you skip the "because". Use lists for lists and tables for comparisons.
- Be concrete. Give numbers instead of adjectives, and name the actor ("the gateway retries twice"). A specific claim that turns out wrong is more useful than a vague one, because a reviewer can correct it.
- Label each important number as measured, derived, estimated or assumed, with its source and time window.
- Refer to decisions, contracts, risks and milestones by short names and link to them. Keep a name once it has been used in discussion. If a name must change, note the old one in the review log.
- Make sections self-contained, so each still makes sense when read on its own.
- Do not paste full schemas or code. Where a shape helps a reader see the decision, show a few lines of it as an illustration, and link the rest.
- Keep implementation steps out. If a section has no trade-off, it is a task list and belongs later.
- Write a condition or a check as a gate ("milestone B does not start until …", "must be confirmed before …") only when the person states it as a hard requirement. What you are unsure of is a risk or an open question, not a gate you add on their behalf.

#### Diagrams

Use Mermaid blocks only, so the diagrams stay readable and editable as text.

- Start with a context diagram (the system as one box with its users and neighbors). Add a second diagram one level down (apps, services, data stores) only when the change is inside the system.
- Pick the type that fits: `flowchart` for structure and data flow, `sequenceDiagram` for interactions, `stateDiagram` for lifecycles, `erDiagram` for data.
- One diagram answers one question. Stay near the diagram size setting and split rather than grow.
- Label every line with how A uses B, group elements by boundary, and give each diagram a title and a legend. Refer to each diagram from the text.
- Use the syntax of the diagram type you chose, so the result still renders. In a `flowchart`, that is `subgraph` for boundaries, a direction (`LR` or `TB`) and `classDef` for highlighting. A `sequenceDiagram` has none of these: group with `box` and highlight with `rect` or a note.
- Show before and after as the same diagram twice, with new and changed elements highlighted in the way the diagram type supports.
- Check that each diagram renders if you have a way to. If not, tell the person they were not rendered.

### 6. Review your own draft

Before the person sees it, review the draft critically against [references/review-checklist.md](references/review-checklist.md). Look for the weakest argument, the missing alternative, the unlabelled claim, the hidden hard-to-reverse step, and a milestone that consumes a contract nobody has produced yet. Fix what you find, or list it under open questions.

Set the header status to In review when you hand the draft to the person.

### 7. Review with the person

- **Start with the points that need their call**, one at a time.
- **Ask how strict feedback is when it is unclear:** a hard requirement, a preference you may trade off, or a question. Ask only when the answer changes what you do.
- **Disagree openly when you have a reason.** If feedback conflicts with the evidence, an agreed decision or a hard-to-reverse risk, say so once, with the reason, the cost and an alternative. Then follow their call. Do not comply silently, and do not keep re-arguing.
- **Capture the reason, not just the verdict.** When they decide without saying why, ask one short question, or propose the reason you infer and ask them to confirm it: "Option 1, because it covers future cases such as multi-currency. Correct?" If they prefer not to give one, record "no rationale given". Never invent one.
- **Fold every outcome into the file.** Update the body, write the person's reason and any "yes, if" condition next to the decision it belongs to, move rejected ideas to the abandoned ideas section with one line on why, and add a review log entry: what was asked, what changed (by name), what was decided, why, and any disagreement you raised and how it ended.
- **Do not reopen agreed points.** A decision marked "agreed" changes only when the person asks.
- **Do not add process.** No extra approvals, meetings or reviewers unless the person asks. When someone else must weigh in, prepare a short, self-contained question for them with only the part they need and a link to the rest. Record their answer on the decision it affects.

### 8. Close the decision

Close only on an explicit statement from the person. A "looks good" on one section is not acceptance. Before setting Accepted, run the checklist again and confirm that every decision is agreed, no spike is still running, and no open question blocks the decision. If one does, say so and ask.

When the person accepts, rejects or withdraws the RFC:

1. Fill in the decision outcome: result, date, decider, and any conditions.
2. Set the status in the header.
3. On acceptance, archive the RFC: move the whole feature folder to `openspec/design/archive/YYYY-MM-<feature-name>/`, repair the links the move broke, and link this RFC and every record it replaces to each other, in both directions. [references/after-acceptance.md](references/after-acceptance.md) has the steps. The archived RFC is what gets merged to the main branch. Tasks and tracker items link to the RFC on the default branch, so tell the person that nothing can be published from a breakdown until this merge.
4. From here the RFC's text is not changed again. It is the record of what was discussed and decided, not documentation that is kept in step with the code. It does not need to be: it fixes direction, and the detail that implementation works out is recorded where it is decided ([references/after-acceptance.md](references/after-acceptance.md), "What implementation may change"). The only later edit is a link to the RFC that replaces it.
5. On acceptance, offer the two follow-ups in [references/after-acceptance.md](references/after-acceptance.md): breaking down the first milestone, and adding the implementation rule to the repo.
6. On rejection or withdrawal, commit the outcome on the RFC's branch and stop there. The RFC is not archived and is never merged to the main branch. Tell the person the branch or pull request can be closed without merging. Closing or deleting it is their call.

Implementation starts only after acceptance.

### 9. Write a new RFC when the direction changes

Most of what implementation learns is detail, and detail needs no new RFC: a contract gains a field, an illustrated shape comes out differently, a piece of work moves to the next milestone. It is decided where it comes up and reported there.

A follow-up RFC is for a change of direction: an agreed decision is reversed, a goal or a milestone's outcome changes, a boundary moves, a hard-to-reverse step is done differently, or a contract can no longer give its consumers what they rely on. Then the person decides again, on a new RFC file in its own folder in the design folder. The accepted RFC keeps its text and only gains links to the follow-up. A change of direction never happens quietly inside an implementation change.

The follow-up goes through the same steps as any RFC, from the direction check to acceptance and the archive. It covers only what changes, so it is usually short. [references/after-acceptance.md](references/after-acceptance.md) tells the two cases apart, and says how a follow-up is scoped and how the two RFCs are linked. It also covers how smaller technical decisions are recorded once the RFC is accepted.

## Output

- The RFC file at the agreed path, with its status and review log up to date. After acceptance: the feature folder in the archive, with no broken links.
- A short message to the person: what is proposed, how many points need their call, and what you could not verify.
