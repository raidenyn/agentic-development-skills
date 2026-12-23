## ADDED Requirements

### Requirement: Kind and skill of a board item
The contract SHALL say how the kind of an item is told, by its Phase: `Close` is the plan item of a milestone, `Planning` a planning item, `Outline` an outline, anything else, an empty Phase included, a task. The one exception is an item that the planning side gave a plan marker (below): it is a plan item whatever its Phase. It SHALL name the settings line that holds the skill of each of the first three: `skill.Close`, `skill.Planning` and `skill.Outline`, a skill matching `[a-z0-9-]+(:[a-z0-9-]+)?` with at most 128 characters. A task has none.

A runner SHALL require no marker in an item's body. The contract SHALL define two lines for the planning side's own use, by which it recognises what it published: the task key, the whole first line `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->`, and the plan marker, the whole first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`. A planning tool SHALL set Phase `Close` on every item it gives a plan marker, and a runner SHALL NOT start an item that has the marker and another Phase. The contract SHALL also define the bold label `Ready to start when:` with the words that mean no condition, and the question record `conductor-questions.md`.

#### Scenario: The kinds
- **WHEN** the examples of `contract.json` are read by the conductor's own code
- **THEN** each example's kind is the one the contract gives

#### Scenario: An issue without a marker
- **WHEN** an example has no marker and no Phase
- **THEN** it is a task

#### Scenario: Settings lines
- **WHEN** a settings block holds the three lines of the contract with the skills the planning side ships
- **THEN** the conductor's parser reads each skill and finds no gap

## MODIFIED Requirements

### Requirement: One written contract
The repository SHALL hold the contract between the skills that publish board items and the runner that starts them in `contracts/board-tasks/`: `README.md` explains it and `contract.json` holds the values a test compares. The manifests of `planning` and `execution` SHALL both list it in `offers.contracts`. Neither module SHALL list the other in `uses`, name a skill of the other, or link into one. Each side SHALL state the lines, names and duties it writes or reads in its own words, because a published skill cannot read `contracts/`. A test SHALL compare both sides with `contract.json` and SHALL fail, naming the side and the value, when one differs.

#### Scenario: Each module alone
- **WHEN** `node scripts/modules.mts check` runs
- **THEN** it finds no crossing between `planning` and `execution` in either direction

#### Scenario: One side drifts
- **WHEN** `task-publishing` creates the Phase option "Closing" instead of "Close"
- **THEN** the contract test fails and names the file and the option

#### Scenario: Status names
- **WHEN** the conductor's Status names and the ones `task-publishing` creates on a new board are compared with the contract
- **THEN** both are `Backlog`, `Ready`, `In progress` and `Done`, spelled the same, and `task-publishing` MAY create more

### Requirement: Unattended mode
A skill that the settings of a board can name for an item SHALL have a section `## Unattended mode` whose first line is `Needs: <skill>, <skill>` or `Needs: none`, naming the skills it runs in the same mode. The section SHALL name each point at which the skill waits for a person when run by hand and what happens instead, the tracker writes it makes, the file its questions are recorded in, when the item is done, and how a later attempt continues. In this mode the skill SHALL ask only through its runner, make no commit, close its own item last, and close before that only what its section lists. Where the section asks for the owner's yes, nothing else SHALL replace it.

The runner SHALL give: the words `in unattended mode` in the instruction that starts the skill; the item and the board; the attempt and, from attempt 2, the earlier worktree; the review model and the number of review rounds; a way to ask the owner that waits for the answer; which accounts' text it trusts; and a worktree at the default branch's head.

#### Scenario: A section without the first line
- **WHEN** a planning skill's section does not start with a `Needs:` line
- **THEN** the contract test fails and names the skill

#### Scenario: A skill of another owner
- **WHEN** a board's settings name a skill that no module here ships and that has the section
- **THEN** the runner starts it with no change to the runner

## REMOVED Requirements

### Requirement: Lines of a board item

**Reason**: the kind and the skill of an item are told by its Phase and the board settings (ADDED "Kind and skill of a board item").

**Migration**: a planning tool sets the Phase; the owner of the board names the skills in its settings block.
