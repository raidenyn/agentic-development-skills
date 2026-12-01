## 1. Pass record

- [x] 1.1 Add a reusable planner to `scripts/affected.mts` that reads the import graph once
- [x] 1.2 Add `scripts/verify-cache.mts` (snapshots, store, filter, units) and `scripts/verify-reporter.mts`
- [x] 1.3 Make `scripts/verify.mts` filter its checks through the record and record each passing unit
- [x] 1.4 Unit tests for the record and integration tests for skipped, rerun and failed units

## 2. Unit runner

- [x] 2.1 Add `scripts/unit-tests.mts` and point `test:unit` and the verify plan at it
- [x] 2.2 Run the lock window tests of the hooked-rules handler and session side by side
- [x] 2.3 Select every unit test when the runner or its reporter changes

## 3. Build format cache

- [x] 3.1 Cache Biome's output in `scripts/build.mts`
