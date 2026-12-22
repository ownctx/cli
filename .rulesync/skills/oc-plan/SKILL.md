---
name: "oc-plan"
description: >-
  Frames a request and plans it before any code: chooses the lane (trivial, bug, or change), accepts
  `.ownctx/setup/<id>/setup.md`, `.ownctx/setup/<id>/<module>.md`, or a handoff folder as framing input, opens `changes/<date>-<slug>/`, grills,
  writes `spec.md` with WHEN/THEN scenarios and `plan.md` with tasks, owned files, dependencies, checks, and
  models, runs plan & spec review, confirms the shipping preset, and hands off the `/oc-build`
  command. Use at the start of a feature, refactor, bug fix, setup, or to park/abandon work: "plan this",
  "how do we approach this", "let's fix this bug", "park this for later", "drop this change".
targets: ["*"]
---

# oc-plan

Frame and plan a request before writing code. Nothing is implemented before the developer's explicit yes on
the plan.

**After a compaction**, re-read `plan.md` (§ Resume, current task, decision log), continue from § Resume's
Step, and reply in the header's `Language:` (files stay in English).

Agents: `oc-explorer` and `oc-researcher` (via [oc-grill](../oc-grill/SKILL.md)),
and `oc-plan-reviewer` (pre-build plan & spec review on multi-task or sensitive plans, including
pre-mortem on sensitive designs).

## 1. Frame

- **Unarchived changes**: this fallback applies on the main branch — if a change folder remains there outside
  `changes/archive/`, read [archive.md](../oc-ship/archive.md#when) and offer to archive it.
  An unarchived parent change folder inherited on a stacked branch is expected until the parent change archives
  on its own PR.
- **Goal, constraints, done-when**: summarize in two or three lines from the request; ask only what the
  request and standing rules leave open as one batch of closed questions (recommended option first).
- **Lane**: state the chosen lane (`trivial`, `bug`, or `change`) and why, following the standing `## Lanes`
  rules (`oc-core.md`; `change` continues through every step below).
- **Base**: each change maps to one branch and one PR. When framing from a handoff or follow-up work while on
  or starting from an open change branch, include a closed question offering to stack on that parent change
  branch alongside the main branch.
- **Worktree**: inspect `git rev-parse --git-dir --git-common-dir`, `git worktree list --porcelain`, and
  `git status --porcelain`:
  - if already inside a linked worktree, stay in it (never nest worktrees);
  - if the main checkout is dirty or busy (uncommitted edits, checked out on a non-main branch, or another
    linked worktree exists in `git worktree list`), include a closed question proposing an isolated worktree
    under `.worktrees/` (via `/oc-worktree`) as the recommended option;
  - if the main checkout is clean and idle, default silently to the main checkout without asking unless the
    developer explicitly asks for a worktree or mentions parallel/background work.

**Framing inputs**:

- **`.ownctx/setup/<id>/setup.md` or `.ownctx/setup/<id>/<module>.md`**: treat as a `change` (e.g. `chore/setup-context` or
  `chore/setup-<module>`) using that setup file as the framing goal; keep it until the final setup task
  verifies and deletes it.
- **Handoff folder**: treat as a `change` using its `handoff.md` as input (open the change folder first in § 2
  and inherit its `Language:`).

## 2. Open the change

- Create `<type>/<slug>` (using a type from [oc-ship § Commit](../oc-ship/SKILL.md#commit))
  from the chosen base: the up-to-date main branch, or the parent change branch when stacking.
- **When scoped to a worktree**: create and bootstrap `.worktrees/<flattened-branch>` on that branch
  from the chosen base via `/oc-worktree` instead of switching branches in the main checkout, and
  write `plan.md`, `spec.md`, and `research/` inside that worktree so the main checkout stays untouched.
- Read [templates.md](templates.md#planmd) and create `changes/<YYYY-MM-DD>-<slug>/plan.md`: status
  `planned`, lane `change`, `Base: <base branch> @ <sha>`, `Branch:`,
  `Worktree:` (`.worktrees/<name>` when used), and `Language:`.
- **From a handoff**: move `handoff.md` and its `research/` into the new change folder and remove the old
  folder from `<main>/.tmp/handoff/`.

## 3. Grill

Read and run [oc-grill](../oc-grill/SKILL.md) to resolve facts into `research/` and record open
decisions in `plan.md` § Decision log. Treat `.ownctx/setup/<id>/setup.md`, `.ownctx/setup/<id>/<module>.md`, or `handoff.md`
as framing input, not pre-decided answers: verify facts at source and ask only genuinely open decisions.

## 4. Spec

Read [templates.md](templates.md#specmd) and write `spec.md`: Problem, Requirements with WHEN/THEN scenarios,
Non-goals, and Checks. Write scenarios for requested behavior only — exclude speculative hypothetical
edge cases. Map each behavioral scenario in `## Checks` to the single lowest test level that proves it
directly (without forcing mock-heavy unit tests when a clean boundary test proves the behavior);
scenarios about skill, rule, or doc text are verified by reading the target file.
Follow `/oc-specs` to write requirements as deltas against `specs/`.

## 5. Plan

Plan the smallest complete change that satisfies every scenario without speculative guards or unasked
hardening. Write tasks in `plan.md`, one per concern, each with:

- the scenarios it serves (cut any task without a scenario behind it);
- owned files (including call sites wiring new code in, affected public docs such as `README.md`, `docs/`, or
  API docs when public behavior or interfaces change, disjoint for any parallel tasks; for behavioral scenarios, name
  the corresponding test file or inline test module per the repository's test layout to extend, or explicitly
  justify any new test file);
- compact `Anchors:` (owned `file:line` or new path + canonical exemplar, reusable helper symbols, covering
  test file + fixture, and applicable rule paths, grounded in `research/code-map.md`);
- dependencies;
- its targeted check (the targeted test command — file, package, class, or test filter per stack — at the
  lowest proving level without forcing mock-heavy unit tests when a clean boundary test proves the behavior
  directly, naming any accepted technical boundary edge cases from grill explicitly, or reading target files
  for text);
- proposed implementer model and effort — read [templates.md](templates.md#models-and-effort) to assign them.

## 6. Confirm

Confirmation runs in two stages with an automatic plan & spec review between them:

1. **Stage 1 — Pre-check and Plan & specs review.** On multi-task (`>= 2` tasks) or sensitive `change` plans,
   run a lightweight self-check first (scenario coverage, task `Anchors`, acyclic DAG and parallel `Owned files`
   separation, model/effort fit). Then read [report.md](../oc-ship/report.md#plan), print the concise
   Plan report (tasks, checks, proposed implementer models, and commit message `docs(plan): plan <slug>`),
   and end cleanly in plain prose with a single sentence asking whether the plan and specs are complete (no
   interactive question dialog and no shipping authorizations yet). Repeat Stage 1 cleanly if revisions are
   requested.
2. **Post-Stage-1 Plan & Spec Review.** Immediately after the developer confirms Stage 1 (and before Stage 2),
   on every **multi-task `change` plan (`>= 2` tasks)** or **sensitive design** (auth, permissions, public
   contracts, irreversible migrations, or what the project rule marks sensitive — skip simple 1-task
   non-sensitive plans), read [briefs.md](briefs.md#plan-and-spec-review) and dispatch
   `oc-plan-reviewer` explicitly by name (`stronger · high`, default budget `at most 15 tool calls`,
   [templates.md](templates.md#models-and-effort)) for Pass 1. Verify each grounded finding (`file:line`,
   standing rule, or `research/code-map.md`), keeping `Blocker`/`Major` defects only (drop speculative guards
   outside the spec and wording/style nitpicks):
   - **Clean Pass 1** (zero confirmed `Blocker`/`Major` findings): proceed directly to **Stage 2**.
   - **Double-locked Pass-2 skip** (at most 1 skip): when Pass 1 returns confirmed `Blocker`/`Major` findings,
     you may apply the fixes, report the concise delta, and skip Pass 2 (and the second Stage-1 round-trip) to
     proceed directly to **Stage 2** **only** when BOTH objective locks hold:
     1. Pass-1 `oc-plan-reviewer` tagged every confirmed finding `[localized]` (zero `[structural]`
        findings); AND
     2. The Pass-1 diff changes zero of: task count/IDs/DAG edges, `Owned files` lists or parallel overlap,
        public API/schema/file-path contracts, `WHEN/THEN` scenarios or non-goals, `Check` commands/test
        targets, or sensitive paths.
   - **Structural Pass-1 fix** (any confirmed finding tagged `[structural]` OR any item in Lock 2 changed):
     **do not confirm the plan or proceed to Stage 2** — revise `spec.md` and `plan.md` (asking the developer
     any open decisions) and return cleanly to **Stage 1**. On confirmation, read
     [briefs.md](briefs.md#plan-and-spec-review) and spawn a fresh `oc-plan-reviewer` **Pass-2 delta**
     at `stronger · medium` (`at most 8 tool calls`, checking only prior findings and changed sections). If
     Pass 2 still surfaces confirmed `Blocker`/`Major` findings (2-pass soft cap), present them directly to
     the developer to choose `Revise once more` vs `Proceed to Stage 2`; otherwise proceed to **Stage 2**.
3. **Stage 2 — Shipping authorization & clean handoff.** Ask **one** standardized closed question with 3
   blast-radius presets (recommended first; skip when already recorded and unchanged on mid-build re-entry):
   - `commit, push, PR` (Recommended) — commit each task and final artifacts, push, and open a draft pull/merge
     request (until archived);
   - `commit, push` — commit each task and final artifacts, and push (no PR/MR);
   - `commit` — commit each task and final artifacts locally only (no push or PR/MR).

On receiving the preset choice:

1. Set status to `confirmed <YYYY-MM-DD>`, record confirmed models and `Approvals: <preset>`, and fill
   § Resume.
2. Commit the change folder with `docs(plan): plan <slug>` via
   [oc-ship § Commit](../oc-ship/SKILL.md#commit)
   (inside the worktree via `git -C .worktrees/<name>` when scoped to one).
3. End cleanly in plain prose (no question and no interactive dialog) showing the exact command to start in a
   fresh session (recommended) or continue in the current session by replying with that same command:

   ```text
   /oc-build changes/<YYYY-MM-DD>-<slug>
   ```

When scoped to a worktree, show the command rooted in the worktree (so build, checks, hooks, and subagents run
natively inside it):

```text
cd .worktrees/<name>
/oc-build changes/<YYYY-MM-DD>-<slug>
```

## Change or abandon

- **Scope moves during build**: preserve completed tasks as `done`, complete any needed research and grilling,
  update `spec.md` and `plan.md`, run `§ 6` Stage 1 + Post-Stage-1 Plan & Spec Review, skip re-asking
  Stage 2's `Approvals:` preset when already recorded and unchanged, set `Status: confirmed <YYYY-MM-DD>`
  (updating § Resume), commit `docs(plan): update plan <slug>`, and always end cleanly in plain prose with
  `§ 6`'s fresh-session `/oc-build` handoff command. (`the lead · spec over plan` amendments staying
  inside non-goals do not need a replan.)
- **Park separate work (handoff)**: write `<main>/.tmp/handoff/<YYYY-MM-DD>-<slug>/handoff.md` from
  [templates.md](templates.md#handoffmd) (always under the main checkout `<main>` resolved via
  [oc-worktree](../oc-worktree/SKILL.md#resolve-the-main-checkout), never inside a linked
  worktree whose `.tmp/` is deleted when the worktree is removed) only when the developer explicitly asks to park work (or end a
  session mid-work), when `.ownctx/setup/<id>/setup.md` defers confirmed heavy follow-ups, or for truly separate major
  future work — never for routine review nits. Reply with a concise 5–8 line chat summary (saved path, top
  verified facts, open questions, and the exact `/oc-plan` start command); never dump `handoff.md`
  verbatim.
- **Abandon**: read [archive.md](../oc-ship/archive.md#abandon) and archive the change folder with
  `status: abandoned`, and offer safe worktree cleanup via
  `/oc-worktree` when the change used one.
