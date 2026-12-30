## ADDED Requirements

### Requirement: Licence of the repository and its skills
The repository SHALL be under the MIT licence: `LICENSE` SHALL hold the MIT text with the line `Copyright (c) 2026 Yuriy Nagaev`, and `README.md` SHALL name MIT and link the file. Every published skill's `SKILL.md` SHALL have `license: MIT` in its frontmatter, so the terms travel with a skill that is installed alone.

#### Scenario: Every skill names the licence
- **WHEN** the frontmatter of every `modules/*/skills/*/SKILL.md` is read
- **THEN** each `license` is `MIT`, and `LICENSE` starts with `MIT License`

#### Scenario: The catalogs carry it
- **WHEN** `build-pages` writes the catalog
- **THEN** every catalog `SKILL.md` keeps its `license: MIT` line beside the release stamp
