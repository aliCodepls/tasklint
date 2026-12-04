# TaskLint

[![ci](https://github.com/aliCodepls/tasklint/actions/workflows/ci.yml/badge.svg)](https://github.com/aliCodepls/tasklint/actions/workflows/ci.yml)

Quality checks for coding tasks used to train and evaluate AI models.

A coding-eval task is only useful if its grading is trustworthy. If the hidden tests pass on the
buggy code, every model looks good. If they are flaky, results are noise. If they only check the
example from the issue, a half-fixed solution gets full marks. TaskLint runs a task the way a
grader would and reports these problems before the task goes into a dataset.

```
$ tasklint fixtures/tasks --environments fixtures/environments
weak-max  FAIL  score 33
  ! structure     ISSUE.md is very short (65 characters); solvers may have to guess the expected behaviour
  ✗ dependencies  base image "python:latest" is not pinned to a version
                  Dockerfile installs packages without an exact version
                    pytest
                  requirements.txt has unpinned requirements
                    requests>=2.0
                    pytest
  ! leakage       ISSUE.md contains lines copied from the hidden tests
                    assert max_of([1, 3, 2]) == 3
                  hidden test files share names with files in repo/, which can shadow or reveal them
                    test_stats.py
  ✓ network
  ✓ behaviour
  ✓ flakiness
  ! mutation      mutation score 63% (5/8 mutants killed)
                    stats.py:3 [delete]  raise ValueError("max_of() of an empty sequence")  ->  pass
                    stats.py:4 [number]  best = values[0]  ->  best = values[1]
                    stats.py:6 [comparison]  if value > best:  ->  if value >= best:
```

## Checks

| Check | Runs code | What it catches |
|---|---|---|
| `structure` | no | Missing files, id/directory mismatch, hidden-test directory already present in the repo, vague or placeholder issue text |
| `dependencies` | no | Unpinned base images (`python:latest`), `pip install`/`npm install` without exact versions, loose `requirements.txt` and `package.json` ranges |
| `leakage` | no | Hidden assertions copied into the issue, lines of the reference fix in the issue, hidden tests duplicated in the repo |
| `network` | no | Tests or test commands that need the network, which fails in a sandbox |
| `behaviour` | yes | Hidden tests that pass on the original code (they don't detect the bug), a reference solution that fails, a patch that edits protected tests, runs close to the timeout |
| `flakiness` | yes | Hidden tests that give different results across repeated runs, on the original or the fixed code |
| `mutation` | yes | Weak hidden tests: small changes to the reference fix that the tests do not notice |

Each error costs 25 points and each warning 7, starting from 100. Any error fails the task and
makes the command exit with status 1, so it can gate CI.

### Mutation testing

TaskLint applies the reference patch, then mutates only the lines the patch added. It flips
comparisons (`<` to `<=`), swaps `and`/`or` and `+`/`-`, bumps number literals, removes `not`,
replaces return values and deletes statements, one change at a time, and runs the hidden tests
against each mutant. A mutant that survives is a wrong fix that would still get full marks.

Some survivors are *equivalent mutants*: changes that cannot alter behaviour, such as
`range(1, n + 1)` becoming `range(1, n + 2)` in a loop that always exits early. Read the listed
survivors before adding tests. A score of 80% or more is reported as fine, below 80% is a warning
and below 50% is an error.

## Task format

TaskLint reads the same layout as [BugBench](https://github.com/aliCodepls/bugbench):

```
my-task/
├── task.json        id, language, environment, test commands, hidden_dir, protected, timeout, env
├── ISSUE.md         the problem statement given to the model
├── repo/            starting code and visible tests
├── hidden/          hidden tests, copied to <hidden_dir> before grading
└── solution.patch   reference solution as a unified diff
```

The Dockerfile for a task's environment is looked up in `environments/<environment>/Dockerfile`
next to the tasks directory or any parent, or in the directory given with `--environments`.

## Usage

Requires Node 22+ and Git, plus whatever the tasks themselves need (Python and pytest for the
fixtures).

```bash
npm install
npm run build
node dist/src/cli.js path/to/tasks              # every task in a directory
node dist/src/cli.js path/to/one-task --verbose # one task, with informational findings
```

```
--backend <local|docker>   run tests on this machine or in <prefix>-<environment>:latest images
--repeat <n>               runs per flakiness check (default 5)
--max-mutants <n>          mutants per task, 0 disables mutation testing (default 25)
--only <checks>            for example --only behaviour,mutation
--fast                     static checks only, nothing is executed
--json                     machine-readable output
--markdown <file>          write a report table, useful as a CI job summary
```

With `--backend docker`, tests run with `--network none`, a 2 GB memory limit, and the current
user's uid, using the images that `bugbench build` creates.

## Results on BugBench

TaskLint runs against every BugBench task in CI. Running it while building BugBench found real
problems, which were then fixed in BugBench:

- `py-async-pool-race`: no hidden test covered a waiter cancelled right after receiving a
  connection, reusing idle connections, or calling `acquire()` after `close()`. Two mutants on
  the reference fix survived because of dead return values.
- `js-emitter-once`: unsubscribing twice could remove a different listener, and nested `emit`
  with `once` listeners was untested.
- `py-csv-quoting`: CRLF line endings and an escaped quote at the very end of a line were not
  covered.
- `js-config-merge`: behaviour for `null`/`undefined` overrides was not specified or tested.
- `py-retry-backoff`: the reference solution had type-normalization code that did nothing.
- All JavaScript tasks: hidden test files had the same names as visible ones.
- A false positive in TaskLint itself: the network check matched a variable named `got`.

Current state, with `--repeat 5 --max-mutants 25`:

| Task | Score | Status | structure | dependencies | leakage | network | behaviour | flakiness | mutation |
|---|---|---|---|---|---|---|---|---|---|
| js-business-days | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 96% |
| js-config-merge | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| js-cursor-pagination | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| js-emitter-once | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-async-pool-race | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 92% |
| py-circular-import | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| py-csv-quoting | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-dedupe-perf | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-interval-merge | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-invoice-rounding | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-lru-recency | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 100% |
| py-retry-backoff | 100 | pass | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ 89% |

`py-circular-import` has no mutation score because its fix only moves an import, which TaskLint
does not mutate.

## Development

```bash
npm test     # compiles, then runs unit tests and integration tests against fixtures/
```

`fixtures/tasks` has one good task and three broken ones (weak tests and leaks, flaky hidden
tests, failing reference). The integration tests check that each problem is reported.

## License

MIT
