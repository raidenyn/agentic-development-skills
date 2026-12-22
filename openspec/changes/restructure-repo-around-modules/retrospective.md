# Retrospective

## Wins

- Every built file left `main`, and the full check passes from a tree without `dist/` (`verify.md` section 6).
- Trying Biome on all Markdown before planning found each file whose layout a program reads, so tasks 8.2 and 8.3 needed no rework.
- The catch-up review found a second, hard-coded list of lint paths in the verify command before any code was written.

## Misses

- Two frontmatter readers were planned to keep the validator's output unchanged. The owner had to ask why; one stricter reader was simpler from the start.
- The first exclusion of rule Markdown from Biome avoided the problem instead of looking for the two settings that solve it.

## Plan deviations

- Tasks 8.1 to 8.4 were added after the first verify, by the owner's request.
- Task 8.1 dropped the PyYAML number and boolean tags instead of moving them; nothing read their result.
- The third catch-up review round was cancelled at the owner's word.

## Skill/workflow compliance

- Each task was built by a fresh implementer and reviewed by a separate reviewer; the whole branch was reviewed twice.

## Surprises

- By default Biome treats Markdown frontmatter as text and changes `*` to `_` inside a rule's regular expressions.

## Promote candidates

- Before excluding files from a tool, look for the setting that makes the tool safe for them.
