---
root: true
targets: ["*"]
description: "oc core: lanes, working principles, delegation, and skill index"
---

# oc — working rules

The project rule (`.rulesync/rules/project.md`) adds the stack, commands, gate (`gate-changed`, optional `gate-ship`, and `gate`), and known failures, and
wins where the two differ. When `.ownctx/setup/<id>/setup.md` or `.ownctx/setup/<id>/<module>.md` is present, run `/oc-plan` on it first.

## Lanes

Frame each request (goal, constraints, done-when), then take a lane:

- **trivial** (no behavior change): `chore/<slug>` branch, edit (sweep refs on renames), `/oc-gate`, `/oc-ship`.
- **bug**: write a failing test reproducing it, fix it, update affected public docs and `specs/` on behavior
  changes, run `/oc-gate`, light review if non-trivial, then `/oc-ship`.
- **change** (new behavior or multi-task work): `/oc-plan`, `/oc-build` after the developer's
  yes (including a fresh whole-change review before ship), then `/oc-ship` in
  `changes/<date>-<slug>/`.

One change maps to one branch and one pull or merge request; stack dependent follow-up work on the parent
change's branch instead of combining multiple changes into one PR.

## Working

- Done is the gate's output: run `/oc-gate` and report its summary line and each `FAIL` excerpt.
- Lead runs `gate-changed` once per code state; implementers run their task's tests and no full gate.
- Deliver complete, minimal in-scope changes: finish genuine loose ends in-branch and skip speculative
  hardening or unasked guards.
- Verify premises at their source (read the code, run the command, or check installed library docs) before
  claiming or planning.
- Reuse existing helpers, types, and patterns; abstract only when a second real caller shares the behavior.
- Keep each fact in one authoritative source (single source of truth) and point to it instead of duplicating it.
- Ask before running destructive git commands (`reset`, force-push, discarding others' work) or weakening checks.
- Stop after two failed attempts on the same failure and report your hypothesis and evidence.
- Reply in the language of the user's latest message; write code, docs, and change files in English.
- Resolve facts from code and docs before asking; ask open decisions as closed questions with context and
  the recommended option first.
- Delegate with complete briefs and check findings before acting: `oc-explorer` for multi-file maps,
  `oc-researcher` for docs/web lookups, `oc-implementer` for planned tasks over a few edits,
  `oc-plan-reviewer` for pre-build plan reviews, and `oc-reviewer` for diffs/audits.

## Skills

- `/oc-plan`: frame, grill, spec, and plan a change (or run `.ownctx/setup/<id>/setup.md` / `.ownctx/setup/<id>/<module>.md`).
- `/oc-grill`: resolve facts and ask open decisions before writing a spec.
- `/oc-build`: execute or resume a confirmed plan through its final whole-change review.
- `/oc-gate`: run `gate-changed`, optional `gate-ship`, or `gate` and diagnose failures.
- `/oc-ship`: commit, write the PR digest, push, open the pull/merge request, and archive.
- `/oc-learn`: on demand, turn a proven lesson into a check, hook, scoped rule, or skill update, or
  curate context.
- `/oc-specs`: maintain living capability specs in `specs/`, synced before review and audited on demand.
- `/oc-worktree`: create, bootstrap, inspect, and safely remove linked worktrees in `.worktrees/`.
