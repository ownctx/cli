---
name: "oc-gate"
description: >-
  Runs the project's verification gate through its own runner: `gate-changed` on the steps a change touches,
  optional `gate-ship` before pushing when § Gate defines one, and `gate` on every step when a named trigger
  calls for it; reports the summary line or the failing lines, reads a log only to quote a failure, and tells
  a flake from a defect. Use before saying a change is done, after each task, before a commit or a push, or to
  diagnose a failing step: "run the gate", "is it green?", "run the tests", "why does this test fail?".
targets: ["*"]
---

# oc-gate

Use this skill to prove a change: done is the gate's output, not a claim. Atomic checks (formatter, linter,
type checker, per-suite tests) remain independent commands composed by the gate. The gate changes nothing; a
failure is reported with its evidence, then fixed, and the gate runs again.

Agents: none.

## Run

1. Read § Gate of the project rule (`.rulesync/rules/project.md`): the runner, the `gate-changed`, optional `gate-ship`, and `gate` targets,
   the steps and their known failures. When it has none, say so and point to `.ownctx/setup/<id>/setup.md` (or ask the
   developer to configure the gate targets).
2. Run `gate-changed`: the project's own tool selects the steps a change touches, or replays the
   unchanged ones, so the loop stays fast. Run it once per state of the code: after each task finishes
   (the lead runs `gate-changed`; an implementer runs only its task's tests) and again only after a fix.
   `gate` runs every step (including deferred suites), reusing the task runner's cache by default without
   stopping on failure; an explicit cache-bypass or reset flag (such as `--fresh` or a cache clean, when
   § Gate defines one) forces a cold run only on the cache-reset triggers below. Projects that still defer
   heavy CI-only suites out of local pre-push runs may define an optional cached `gate-ship` target in
   § Gate; pre-push target selection lives in [oc-ship](../oc-ship/SKILL.md#ship-a-built-change). One atomic check alone runs through its own command or target. The gate prints only
   what failed: a `<step> FAIL (exit N) → <log>` line
   per failing step, then `gate: <p> passed (<r> replayed), <f> failed, <s> skipped → <log folder>`. The
   logs sit in the project's self-ignoring `.tmp/gate/`, or in the OS temp folder's `oc-gate/`
   when that folder cannot be written (a sandbox, a read-only checkout): read the path the lines print.
   `gate-changed` and `gate-ship` stop at the first failing step and count the steps left as skipped, with
   no log; `gate` runs every step.
3. Read the printed lines, not the logs, and report the summary line. A target that prints none follows
   the earlier contract, a line per step: report its `FAIL` lines, or, on exit 0, that none failed. A
   target that fails before its steps is a runner problem: report it with the command's own output.
4. A red `context-budget` step means the always-on context grew past its configured `150`-line
   limit: offer `/oc-learn` to prune or re-scope a rule, or turn it into a check or a project-owned `PostToolUse` hook.

The project's tool decides which steps `gate-changed` runs: a step counted `replayed` is one whose inputs
did not change, its log the replayed output, or the tool's skip line when it keeps none. Under
`gate-changed`, a step the summary does not count was not selected.

## When to run `gate` locally

Separate scope from cache. Run **cached `gate`** (every step, including deferred suites, replaying
unchanged steps through the task runner's cache) when full scope is needed; otherwise `gate-changed` is
the evidence:

- a dependency, the lockfile, a toolchain, or a runtime pin changed;
- the runner's, a check's, or the build's configuration changed (CI-workflow-only edits do not require a
  local `gate` run; CI validates them on a fresh runner);
- diff-based selection cannot match a changed path or cannot run (no base to compare with, or a shallow
  clone);
- before pushing when `gate-changed` defers steps and § Gate defines no `gate-ship`.

Use an explicit **cache-bypass or reset flag** (such as `--fresh` or a cache clean, when § Gate defines
one) strictly when cache integrity itself is in doubt:

- an input outside the runner's cache tracking or external OS/tool state changed;
- a replayed result is in doubt;
- investigating a flaky test.

## A failing step

1. Open its log at the failure only: `grep -n` for the runner's failure markers (`FAIL`, `Error`,
   `error:`, `Traceback`, `panic:`), then read about 30 lines around the first hits. Keep whole logs
   out of the session.
2. Treat each failure as new: every step passes despite recorded known failures. A step failing on a failure
   § Gate lists as known has a broken baseline: report it as a runner problem.
3. Classify a failing test: run it alone, twice, through the step's command narrowed to that test.
   Fails each time: deterministic. Passes sometimes: flaky (timing, shared state). Passes alone, fails
   in the full run: order-dependent. A flaky test is still a failure, fixed at its cause.
4. Fix the code. Change a test only when the plan or the spec changes the behavior it pins, and name
   that scenario. To go green, do not skip, delete, loosen, or retry a test, lengthen its timeout,
   silence a lint rule or lower a threshold, unless the change is about that very check.

**Two attempts.** Stop as the core rule says (`oc-core`, § Working): the evidence is the lines quoted,
the commands run and their results, and what you would try next.

## Report

```text
Gate — <branch> @ <short sha> · gate-changed | gate-ship | gate (<trigger>)
test FAIL (exit 1) → .tmp/gate/test.log
  src/orders/cancel.test.ts › keeps the order visible — deterministic, new
  <the assertion and the first frame, verbatim, at most 15 lines>
gate: 1 passed (0 replayed), 1 failed, 1 skipped → .tmp/gate
Verdict: red, 1 new failure
```

On a green gate the report is the header, the summary line, and the verdict. The lines are the runner's
own, and an excerpt is verbatim. Any edit outside `changes/` after the report voids it: run
`gate-changed` again before a commit. Workflow metadata edits under `changes/` (`plan.md`,
`spec.md`, `digest.md`, `research/`, `archive/`) do not void a green gate report or trigger `gate-changed`
unless § Gate explicitly lints `changes/`.
