# Gaps and decisions

An RFC fixes the direction and leaves detail out on purpose. What it does show beyond the direction, such as the shape of a contract, is an illustration. The breakdown is where most of the missing detail is first noticed, and where an illustration first meets the code. This file says what to do with each kind.

## Five ways to handle a gap

Pick exactly one for every missing detail that matters to the split.

### Leave it to the implementing agent

Use when the choice is local, reversible, and best made with the code open: internal structure, algorithms, helper and local names, test cases inside a module, log placement.

Name it under "Open choices" in the task when the agent might otherwise think it was decided. Trivial choices are not recorded at all.

### Record an assumption

Use when a default is needed to draw task boundaries, the default is safe and reversible, and no behavior visible in the RFC depends on it. A page-size limit the RFC does not mention is an example.

Each assumption has a short name, the default, why it is safe, and how to revisit it. Tasks that rely on it cite it by name and repeat the default, because a copied task does not carry the table. The person sees all assumptions in one list at review and can turn any of them into a question.

An assumption never covers something a contract's consumers rely on. What the RFC says they rely on is delivered by this milestone when the RFC gives it the contract, even when the data behind it only arrives with a later milestone. Leaving it out is a deferral, and a deferral of something the RFC places here needs the person's agreement.

### Ask a blocking question

Use when the RFC leaves a choice open and the answer changes the task list, what a contract's consumers rely on, the data model, security, permissions or behavior a user would see. Also use when the RFC can be read two ways. Detail of a contract that leaves what its consumers rely on intact is not a question: settle it as "Adjust detail the RFC shows" says.

Ask as soon as you find it, together with other open questions where you can. Write the question with the possible readings and your recommendation. Do not write the tasks that depend on the answer until the person has answered. Tasks that do not depend on it can go ahead. Tasks written after the answer go through the same checks as the rest.

A question can also come up after its task was written, for example from the independent review. It is handled the same way: ask, and treat the task as unwritten until the answer is in.

Only the person can leave a blocking question open. If they defer the answer, the task may stand on the recommended reading, on three conditions: it names the question under "Ready to start when", the plan keeps the readings and who deferred it, and nobody starts the task before the answer. A different answer sends the task back through the checks. Writing a task on your own recommendation without asking is guessing.

### Adjust detail the RFC shows

Use when something the RFC shows does not fit the code, and its direction still holds: a contract needs another field, operation or error case, a shape comes out differently from the illustration, a piece of work fits better in the next milestone while this one still delivers its outcome, or two milestones need an order the RFC does not state.

Settle it in the plan. Record it under "Differs from the RFC" with the reason, write the tasks on it, and show the list of these to the person in the review. A choice that will outlive the milestone also gets a one-page decision record in the RFC's folder, which says what it adjusts. A breakdown that commits nothing, as in unattended mode, keeps the decision in the plan and gives the record to the first task that builds on it, as part of that task's work. Work moved to another milestone names the task that receives it, or the milestone when it has no tasks yet.

Check one thing first: every consumer of a contract still gets what the RFC says it relies on, and every milestone still delivers its outcome. If not, it is the next case.

### Propose a follow-up RFC

Use when the direction does not hold: an agreed decision would have to be reversed, the milestone's outcome cannot be delivered or needs scope the RFC does not give it, a boundary would move, a hard-to-reverse step would be done differently, or a contract cannot give its consumers what they rely on.

Quote the RFC text, state the problem with file paths, and propose the new text. Stop the part of the milestone it affects until the person decides. The RFC's text is not changed, so an approved change is written as a follow-up RFC (the `feature-rfc` skill covers it).

An idea for a feature the RFC did not ask for goes to the person the same way. It never becomes a task on its own.

## Where a decision belongs

Three questions place any decision:

- **How many tasks depend on it?** If two or more, it is decided before those tasks are written.
- **How expensive is it to undo?** If undoing it needs a data migration, a break in a public interface or coordination between people, it is decided before the tasks.
- **Can it only be decided well with the code open?** If so, and it affects only one task, it is left to the implementing agent.

A simple test: if changing the decision later would mean editing more than one task, decide it before the tasks. If it would change only the task it appears in, defer it.

| Decision                                                                                                          | Where                                                                           |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Module boundaries, what the milestones share and rely on, the approach to data, auth and errors, rollout strategy | The RFC. If missing, it is a blocking question, or a follow-up RFC              |
| The exact shape of a contract a milestone produces: fields, names, types, error cases                             | The breakdown of the producing milestone, recorded in its plan                  |
| An interface, event or config key shared by two tasks in this milestone                                           | A milestone-level contract, written during the breakdown                        |
| The name of something several tasks add to, such as a spec capability                                             | The plan, with the task that creates it. For a whole RFC, the shared vocabulary |
| Acceptance criteria, verification commands, the order of migration steps, which guard covers which task           | The breakdown                                                                   |
| Internal structure, algorithms, local names, test cases inside a module, where to log                             | The implementing agent                                                          |
| A name that appears in a public interface, a config key or a database column                                      | Wherever the contract that holds it is decided, never the implementing agent    |

## Checking for a design gap

Before slicing, ask whether any of these is true and not already settled by the RFC:

- Two or more tasks must agree on an interface or data shape that is not defined precisely.
- Two or more tasks would each create or name the same shared thing: a spec capability, a package, a config section, a directory.
- Persistent data or a public interface changes.
- A migration must keep old and new versions working at the same time.
- Security or permission boundaries change.
- A performance target could change the structure.
- The code offers two or more plausible places to integrate, and the RFC does not say which.
- The repository has no existing example of the pattern being introduced.
- A question can only be answered by trying it.

If one is true, settle it first, in the lightest form that works:

| The gap                                                        | Form                                                                                                                                                                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A seam between tasks                                           | A milestone-level contract: types, a schema or an error table, with one producing task, or one per part when several tasks build it. Where practical the producing task lands it in code so later tasks consume the merged thing |
| A durable choice between alternatives, inside the RFC's bounds | A one-page decision record in the RFC's folder                                                                                                                                                                                   |
| A question about what is feasible                              | A spike, run now (see below)                                                                                                                                                                                                     |
| A missing example                                              | Make the first task that introduces the pattern the reference, and put it early                                                                                                                                                  |

Keep the scope to this milestone. If the gap is in the RFC's direction, it needs a follow-up RFC.

When one person runs the tasks one after another, a lighter path is allowed for a seam: the plan says what the consumers need from it and which task produces it, the producing task settles the rest with the code open, and the consuming tasks are reconciled when it has merged. Every task of the milestone is written in the breakdown, because nothing later writes the ones left out.

## Spikes

A spike is right when the answer would change the task list. It is run now, during the breakdown, because a task list written around an open question has to be rewritten when the answer comes, and the tasks behind it cannot start until then.

- **Small question:** answer it in this session, by reading library source or running a short script, inside the inline budget.
- **Bigger question:** start a separate session for it at once, inside the standalone budget, with written questions and a stop condition. Go on with the parts of the breakdown that do not depend on it.

Either way the findings go into the plan, under "Findings from the code": what was tested, what was not, the results, and a link to the throwaway code. Write the tasks that depend on the answer after it is in.

**When a spike would be huge.** If it would pass the standalone budget, or needs people or an environment you cannot reach, do not make it the first task of the list. That would publish a list whose other tasks are guesses. Ask the person, as a blocking question, with the ways out you see:

- a narrower question that a small spike can answer;
- a split that does not depend on the answer;
- running the experiment as its own piece of work, with the breakdown waiting for it;
- going ahead on a named risk, with what changes if it turns out badly.

A spike is written as a task only when the person chooses that. The tasks that depend on it stay unwritten until it has reported.
