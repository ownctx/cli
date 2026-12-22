# Briefs

Read [writing.md](../oc-learn/writing.md#skills-and-briefs) before drafting a brief.

- [Implementer](#implementer) · [Reviewer](#reviewer)

## Implementer

```text
Goal: <one-line change goal>. Standing rules bound the work; then spec scenarios and non-goals; then plan tasks; then the decision log.
When a lower source falls short of a scenario, build to the scenario and say so in your report.
Implement task #<n> of changes/<folder>: <subject>.

Spec slice: changes/<folder>/spec.md (scenarios: <names>), plan.md § Tasks #<n> and § Decision log.
Anchors: <owned file:line or new path + canonical exemplar; reusable helpers; test file + fixture; applicable rules>.
Established: <fact — source>. Ruled out: <option — why>.
Owned files: <paths>.
Read boundary: 3-tier policy (Tier 0 anchors/owned/rules → Tier 1 autonomous targeted 1-hop imports/types/callers → Tier 2 stop & emit Budget-Checkpoint; no repo-wide scans).
Beside you: <none, or parallel tasks and shared contract signatures>.
Scope: deliver the task cleanly and completely; delete unused code/refs (load .rulesync/skills/oc-build/sweep.md on removals/renames).
Check: run <targeted test command> and report its last line and any failure excerpts (no full gate).
Run no git command that writes; start no server. Budget: at most <N> tool calls.
Answer: changed paths, test verification, targeted check result, suppressions, deviations, and Budget-Checkpoint if stopped.

Invariants:
- Tests: observable outcome that fails without the change (fail-first on bug lane).
- No filler: no tautologies, mock spies, cosmetic pinning, or redundant permutations.
- Scope: edit owned files only; emit Budget-Checkpoint on Tier-2 stop or 1 call left.
```

## Reviewer

```text
Dispatch: `oc-reviewer` (fresh, `stronger · high`).
Goal: <one-line change goal>. Standing rules bound the work; then spec scenarios and non-goals; then plan tasks; then the decision log.
Review the whole change in changes/<folder> before shipping (`git diff <base sha>...HEAD`).

Diff: git diff <base sha>...HEAD (plus untracked files from `git ls-files --others --exclude-standard` if any).
Read: spec.md, plan.md, touched living specs in `specs/`, affected public docs if public behavior or interfaces changed, and the changed files with the project rule and scoped rules.
Checks: `gate-changed` is green (<summary line>).
(Bug lane: Scenario: <bug report>; reproducing test: <name>.)

Read-only: edit no file; rely on the green gate (no full gates, linters, or already-green tests).
Budget: at most <N> tool calls (default 20).
Answer: ranked findings (file:line, breaks, evidence, concrete fix), any genuine stop for the developer, and
budget status — or "none" when clean.
```
