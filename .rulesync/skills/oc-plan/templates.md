# Change folder templates

Skeletons for `changes/<YYYY-MM-DD>-<slug>/` and optional handoffs. Delete sections that do not
apply and keep each file reflecting the current state.

- [`spec.md`](#specmd) · [`plan.md`](#planmd) · [Models and effort](#models-and-effort) ·
  [`handoff.md`](#handoffmd)

| File | Holds | Written by |
| --- | --- | --- |
| `spec.md` | what and why: requirements with WHEN/THEN scenarios | `/oc-plan` |
| `plan.md` | status, § Resume, tasks, and decision log | `/oc-plan`, `/oc-build` |
| `research/` | exploration maps and docs/web research notes | `/oc-grill` |
| `digest.md` | concise PR description and archive entry | `/oc-ship` |
| `handoff.md` | optional framing when planned from a handoff | `/oc-plan` |

## spec.md

The spec names observable behavior; the plan names files.

````markdown
# <slug> — spec

## Problem
<what is wrong or missing, for whom, in two to four sentences>

## Requirements

### <requirement in one sentence>
- Scenario: <name>
  - WHEN <trigger and starting state>
  - THEN <observable outcome>

## Non-goals
- <what this change leaves out, and why>

## Checks
| Scenario | Test, command, or read |
| --- | --- |
| <name> | `<targeted test command at lowest proving level>` |
| <text/doc scenario> | read of `<target file>` |
````

## plan.md

Keep the header and § Resume current so a resumed session or post-compaction turn picks up cleanly.

````markdown
# <slug> — plan

Status: <planned | confirmed YYYY-MM-DD | in progress | built | shipped | abandoned> · Lane: change
Base: `<base branch>` @ <sha> · Branch: `<type>/<slug>`
Worktree: `.worktrees/<name>` (omit when planned on the main checkout)
Models: stronger = <per tool>; faster = <per tool> · Approvals: <commit, push, PR | commit, push | commit>
Language: <language of the developer's messages>

## Resume
- Read first: `spec.md`, then this file's tasks and decision log.
- Done: <completed tasks>.
- Next: <next task or final review>.
- Step: <current step>.

## Tasks
| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | <subject> | pending | `<paths, including corresponding test file or inline test module to extend>` | — | `<targeted test command or read>` | faster · medium |

### #1 <subject>
- **Scenarios**: <spec scenarios covered>
- **Anchors**: <owned `file:line` or new path + canonical exemplar; reusable helpers; covering test file + fixture; applicable rule paths>
- **Deliverables**: <what to build, decisions applied, and why a new test file is justified if not extending an existing one>

## Decision log
| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| <decision> | <answer> | <why> | <research file, path, "the developer, YYYY-MM-DD", or "the lead · <source>"> |
````

Task statuses: `pending`, `in progress`, `done`, `dropped`. Each task with behavioral scenarios names the
corresponding test file or inline test module per the repository's test layout (colocated or mirrored test
tree) it extends, or justifies a new test file explicitly; pick the lowest proving level without forcing
mock-heavy unit tests when a clean boundary test proves the behavior directly. Plan review Pass 1 and final
whole-change review run on `stronger · high`; Plan review Pass 2 delta, curation, and `specs/` audits run on `stronger · medium`.

## Models and effort

| Work | Tier · effort |
| --- | --- |
| planning, plan review Pass 1 (`oc-plan-reviewer`), final whole-change review (`oc-reviewer`) | stronger · `high` |
| complex implementation (cross-module design, migrations, open-ended bugs, subtle state/concurrency) | stronger · `high` |
| plan review Pass 2 delta (`oc-plan-reviewer`), curation (`/oc-learn`), `specs/` audit (`/oc-specs`), logic- or API-heavy implementation (multi-file refactors, tricky edge cases, external APIs, unfamiliar domains where factual accuracy matters) | stronger · `medium` |
| well-specified procedural / tool-heavy implementation (localized features/fixes following an existing pattern, tests, scripts/CLI iteration once `spec.md` and `plan.md` settle the design) | faster · `high` |
| simple / mechanical implementation (single-pattern edits, docs/config, renames/re-renders), code exploration (`oc-explorer`), docs research (`oc-researcher`) | faster · `medium` |

`medium` is the floor: no task uses `low`, and routine tasks avoid `xhigh`. Reserve `stronger · high` for
planning, Pass-1 plan review, whole-change review, and complex work. In the mid tier, prefer `stronger · medium` when multi-file design,
subtle logic, or API/factual accuracy dominates (fewer turns and higher factual recall at comparable or lower
real cost than `faster · high`); prefer `faster · high` when the spec and plan already settle the design
and execution is procedural or tool/test-heavy. Restrict `faster · medium` to mechanical edits or read-only
lookups grounded in files or cited docs.

Pass the task's model and effort where the tool supports them:

- Claude Code: pass `model` (an alias) and `effort` in the spawn call; the model passed wins over the agent file's.
- Codex CLI: name the agent, the model `<id>`, and the reasoning effort `<level>` in the instruction; the agent file's `model` and `model_reasoning_effort` win over those named at spawn, so a task's model applies only where the file sets none.
- Antigravity CLI: pass the matching `<Model> (<Effort>)` option from `invoke_subagent`'s `Model` enum resolved from `plan.md`'s `Models:` header (defaulting to `stronger = Gemini Neon` and `faster = Gemini Helium`: `Gemini Neon (High)` for `stronger · high`, `Gemini Neon (Medium)` for `stronger · medium`, `Gemini Helium (High)` for `faster · high`, `Gemini Helium (Medium)` for `faster · medium`). If those enum options are unavailable, fall back to `inherit` (when the lead runs on a stronger model, else `pro`) for `stronger`, `flash` for `faster`, or `flash_lite` for trivial high-volume scans. Message an idle subagent on the same model via `send_message` to keep context and prompt cache warm.

## handoff.md

Create `<main>/.tmp/handoff/<YYYY-MM-DD>-<slug>/handoff.md` (with `<main>/.tmp/.gitignore` holding `*`
if missing) only on explicit developer request or for truly separate major future work. Resolve `<main>`
via `git worktree list --porcelain` (first `worktree <path>`) so handoffs survive linked worktree removal. Reply in chat with a
concise 5–8 line summary (saved path, top verified facts, open questions, and exact `/oc-plan` start
command); never dump `handoff.md` verbatim.

````markdown
# <slug> — handoff

Written from: `<branch>` @ <sha>, <change folder or none>
Language: <language of the developer's messages>

## Goal
<what the future work should achieve>

## Facts
- <fact> — <source: `file:line`, URL, or command output>

## Open questions
- <question for `/oc-grill`>

## Start
```text
/oc-plan .tmp/handoff/<YYYY-MM-DD>-<slug>
```
````
