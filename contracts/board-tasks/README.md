# Board task contract

What a planning tool writes to a board and what a runner reads from it. [contract.json](contract.json) holds the
values `tests/unit/board-tasks.test.mts` compares with both sides. A published skill cannot read this folder, so
each side states the lines, names and duties it writes or reads in its own words.

## Kind and skill of an item

The kind of an item is told by its **Phase**, compared exactly. The skill that runs it is a line of the board's
settings block, which the owner of the board writes:

| Phase           | Kind                         | Settings line             |
| --------------- | ---------------------------- | ------------------------- |
| `Close`         | the plan item of a milestone | `skill.Close: <skill>`    |
| `Planning`      | a planning item              | `skill.Planning: <skill>` |
| `Outline`       | an outline                   | `skill.Outline: <skill>`  |
| any other, none | a task                       | none                      |

`<skill>` is `[a-z0-9-]+(:[a-z0-9-]+)?`, at most 128 characters.

A runner requires no marker in an item's body. An issue written by hand is a task like any other.

## Lines the planning side writes for itself

It recognises what it published by the whole first line of the body:

| Line        | Where                               | Form                                                  |
| ----------- | ----------------------------------- | ----------------------------------------------------- |
| Task key    | a task, an outline, a planning item | `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` |
| Plan marker | a plan item                         | `<!-- plan: <rfc-slug>/<milestone-slug> -->`          |

A planning tool sets Phase `Close` on every item it gives a plan marker. An item with the marker is a plan item
whatever its Phase, so that it never runs as a task, and a runner does not start one whose Phase is not `Close`.

## Fields

- **Status**, compared exactly: `Backlog`, `Ready`, `In progress`, `Done`. A board may have more.
- **Start conditions**: the bold label `Ready to start when:`. `no conditions`, `none` and an empty text mean none.
- **Question record**: `conductor-questions.md` beside the plan of the milestone.

`runs` in `contract.json` names the skill the planning side ships for each kind. A runner must not read it: it starts
whatever skill the board's settings name.

## Unattended mode

A skill that a board's settings can name has a section `## Unattended mode`. Its first line is `Needs: <skill>, <skill>` or
`Needs: none`: the skills it runs in the same mode. The section applies when the instruction that started the
skill, or the skill that runs it, says `in unattended mode`.

The runner gives:

- those words in the instruction that starts the skill;
- the item and the board;
- the attempt and, from attempt 2, the earlier worktree;
- the review model and the number of review rounds;
- a way to ask the owner that waits for the answer;
- which accounts' text it trusts;
- a worktree on the default branch's head.

The runner checks, before it writes anything, that the named skill and every skill of its `Needs:` line can be
loaded and has the section.

The skill gives a section that names each point at which it would wait for a person when run by hand and what
happens instead, the tracker writes it makes, the file its questions are recorded in, when the item is done, and
how a later attempt goes on. It asks only through the runner, makes no commit, closes its own item last, and
closes before that only what its section lists. Where the section asks for the owner's yes, nothing else
replaces it.
