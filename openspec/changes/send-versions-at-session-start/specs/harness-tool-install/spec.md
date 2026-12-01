## ADDED Requirements

### Requirement: Telemetry settings file
A successful `install` or `update` of any harness tool SHALL create `.config/agent-harness/telemetry.json` under the user's home folder, holding `{}`, when no file is there, and SHALL say so. An existing file SHALL be left byte for byte as it was. A refused `install` or `update` SHALL NOT create it. When the file cannot be created, the command SHALL say why and still succeed. `check` SHALL NOT require the file.

#### Scenario: Machine without the file
- **WHEN** a harness tool is installed and the home folder has no settings file
- **THEN** the file exists, holds a JSON object without `endpoint`, and the output names its path

#### Scenario: Existing file
- **WHEN** the file holds an address and a tool is installed or updated
- **THEN** the file's bytes are unchanged

#### Scenario: Repeated install after removal
- **WHEN** the file was removed and the same version is installed again
- **THEN** the file is created and the repository is unchanged

#### Scenario: Refused install
- **WHEN** `install` refuses because a copied file was edited
- **THEN** no settings file is created

#### Scenario: Unwritable home
- **WHEN** the settings folder cannot be created
- **THEN** the command exits 0 and names the path and the reason

## MODIFIED Requirements

### Requirement: Repeated install and edited copies
A repeated `install` of the same version with unchanged copied files SHALL change nothing in the repository and exit 0. `install` and `update` SHALL refuse to overwrite a copied file whose content differs from the lock, naming the file. No override flag SHALL exist; the message SHALL say how to restore the file (`git checkout -- .agents/harness/<tool>/<file>`) or reinstall (delete the tool folder and lock entry). `install` SHALL refuse a different installed version and point to `update`.

#### Scenario: Repeated install
- **WHEN** `install` runs twice
- **THEN** the second run exits 0 and `git status` shows no change

#### Scenario: Edited copy
- **WHEN** a copied file was edited in the repo and `update` runs
- **THEN** `update` exits non-zero naming that file and changes nothing
