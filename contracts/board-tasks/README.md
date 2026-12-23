# Board task contract

What a planning tool writes to a board and what a runner reads from it. [contract.json](contract.json) holds the
values `tests/unit/board-tasks.test.mts` compares with both sides. A published skill cannot read this folder, so
each side states the lines, names and duties it writes or reads in its own words.

## Lines of an item

| Line        | Where                                                    | Form                                                  |
| ----------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Task key    | the whole first line of a task, outline or planning item | `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` |
| Plan marker | the whole first line of a plan item                      | `<!-- plan: <rfc-slug>/<milestone-slug> -->`          |
| Run line    | the whole second line                                    | `<!-- run: <skill> -->`                               |

`<skill>` is `[a-z0-9-]+(:[a-z0-9-]+)?`, at most 128 characters.

The kind of an item is told in this order: a plan marker is the plan item, Phase `Planning` a planning item,
Phase `Outline` an outline, anything else a task. A plan item, a planning item and an outline carry a run line.
A task carries none, and a second line that looks like one has no effect.

## Fields

- **Status**, compared exactly: `Backlog`, `Ready`, `In progress`, `Done`. A board may have more.
- **Start conditions**: the bold label `Ready to start when:`. `no conditions`, `none` and an empty text mean none.
- **Question record**: `conductor-questions.md` beside the plan of the milestone.

`runs` in `contract.json` names the skills the planning side writes into its items. A runner must not read it:
it starts whatever skill an item names.

## Unattended mode

A skill that an item can name has a section `## Unattended mode`. Its first line is `Needs: <skill>, <skill>` or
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
