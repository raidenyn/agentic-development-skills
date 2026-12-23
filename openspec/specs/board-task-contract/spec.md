# board-task-contract Specification

## Purpose

The format in which a planning tool writes tasks to a board and a runner reads them: the marker lines of an item, the line that names the skill that runs it, the fields and Status names, and what a runner and a skill owe each other in an unattended run.

## Requirements

### Requirement: One written contract
The repository SHALL hold the contract between the skills that publish board items and the runner that starts them in `contracts/board-tasks/`: `README.md` explains it and `contract.json` holds the values a test compares. The manifests of `planning` and `execution` SHALL both list it in `offers.contracts`. Neither module SHALL list the other in `uses`, name a skill of the other, or link into one. Each side SHALL state the lines, names and duties it writes or reads in its own words, because a published skill cannot read `contracts/`. A test SHALL compare both sides with `contract.json` and SHALL fail, naming the side and the value, when one differs.

#### Scenario: Each module alone
- **WHEN** `node scripts/modules.mts check` runs
- **THEN** it finds no crossing between `planning` and `execution` in either direction

#### Scenario: One side drifts
- **WHEN** a planning template writes `<!-- runs: rfc-breakdown -->` as the second line
- **THEN** the contract test fails and names the template and the run line

#### Scenario: Status names
- **WHEN** the conductor's Status names and the ones `task-publishing` creates on a new board are compared with the contract
- **THEN** both are `Backlog`, `Ready`, `In progress` and `Done`, spelled the same, and `task-publishing` MAY create more

### Requirement: Lines of a board item
The contract SHALL define: the task key, the whole first line `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->`; the plan marker, the whole first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`; and the run line, the whole second line `<!-- run: <skill> -->`, `<skill>` matching `[a-z0-9-]+(:[a-z0-9-]+)?` with at most 128 characters. It SHALL say how the kind of an item is told: a plan marker is the plan item, Phase `Planning` a planning item, Phase `Outline` an outline, anything else a task. A plan item, a planning item and an outline SHALL carry a run line, and a task SHALL carry none. It SHALL also define the bold label `Ready to start when:` with the words that mean no condition, and the question record `conductor-questions.md`.

#### Scenario: The three kinds
- **WHEN** the examples of `contract.json` are read by the conductor's own parser
- **THEN** each example's kind and skill are the ones the contract gives

#### Scenario: A task with a second comment line
- **WHEN** an ordinary task's second line is a run line
- **THEN** it is run as a task and the line has no effect

### Requirement: Unattended mode
A skill that a board item can name SHALL have a section `## Unattended mode` whose first line is `Needs: <skill>, <skill>` or `Needs: none`, naming the skills it runs in the same mode. The section SHALL name each point at which the skill waits for a person when run by hand and what happens instead, the tracker writes it makes, the file its questions are recorded in, when the item is done, and how a later attempt continues. In this mode the skill SHALL ask only through its runner, make no commit, close its own item last, and close before that only what its section lists. Where the section asks for the owner's yes, nothing else SHALL replace it.

The runner SHALL give: the words `in unattended mode` in the instruction that starts the skill; the item and the board; the attempt and, from attempt 2, the earlier worktree; the review model and the number of review rounds; a way to ask the owner that waits for the answer; which accounts' text it trusts; and a worktree at the default branch's head.

#### Scenario: A section without the first line
- **WHEN** a planning skill's section does not start with a `Needs:` line
- **THEN** the contract test fails and names the skill

#### Scenario: A skill of another owner
- **WHEN** a board item names a skill that no module here ships and that has the section
- **THEN** the runner starts it with no change to the runner
