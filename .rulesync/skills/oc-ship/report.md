# Chat reports

Concise shared format for chat summaries at the two core workflow milestones (`#plan` and `#build-and-ship`),
keeping full detail in files on disk (`spec.md`, `plan.md`, `digest.md`).

## Visual grammar

Keep output readable across CLI terminals and IDE chat panes:

- Lead directly with the outcome (never start with `"Summary:"`), using only Markdown headings, flat bullets,
  narrow 3–4 column tables with short cells (no long paths or URLs inside cells), and optional compact 1D or
  tree ASCII-Unicode (`→`, `├─`, `└─`, `<= 6` lines, only when architecture or execution flow changed).
- Use zero `mermaid` fenced blocks, zero raw HTML tags (such as `<details>` or `<summary>`), and zero 2D
  multi-box ASCII diagrams.
- Never dump `spec.md`, `plan.md`, `digest.md`, or raw `git diff` verbatim in chat, and never narrate tool
  calls play-by-play; point to file paths for detail.

## Adaptive sizing

- Omit empty sections (for example, omit `Decisions & Plan Deviations` when none occurred).
- **Small** (1–2 tasks): ~10–15 lines; fold `Tasks` or `Verification` into a concise bullet list.
- **Medium** (3–6 tasks): ~20–35 lines; use the narrow table.
- **Large** (7+ tasks): cap at ~45 lines; group deltas by theme and point to `spec.md`, `plan.md`, or
  `digest.md` for full detail.

## Plan

Printed once at Stage 1 of `/oc-plan` after writing `spec.md` and `plan.md` (and again if revised).
End in plain prose with one simple completion question — no interactive approval dialog or shipping preset
question yet.

```markdown
## `<slug>` — planned

<1–2 sentences: what was understood, target area, approach, and key non-goal boundary.>

### Scope & Key Decisions

- <key decision or scope boundary> — <brief reason>
- **Files**: `<change folder>/spec.md`, `<change folder>/plan.md` (and `research/` if written)

### Tasks

| # | Task | Check | Model |
| --- | --- | --- | --- |
| 1 | <concise deliverable> | <targeted check or read> | <tier · effort> |

### Hot Spots & Next

- <assumption, risk, or trade-off to review; omit if none>
- **Planned commit**: `docs(plan): plan <slug>`

<Single plain-prose sentence asking whether the plan and specs are complete.>
```

## Build and ship

Print **one** unified report when `/oc-ship` finishes (when `/oc-build` chains into
`/oc-ship`), or at the end of `/oc-build` when `/oc-ship` is not run. Never print two
back-to-back build and ship reports. When a draft `change` PR/MR is open, close with one short plain-prose
sentence inviting the developer to archive once human review is complete (pushing the archive commit and
marking the PR/MR ready) — never print a quoted English trigger phrase.

````markdown
## `<slug>` — <built | pushed → branch | shipped (draft) → PR URL | shipped → PR URL>

<1–2 sentences: outcome and user-visible or operational effect.>

### Before → After & Flow

- <old behavior or config> → <new behavior or config>

```text
<optional <= 6-line 1D or tree flow using →, ├─, └─; omit unless architecture/flow changed>
```

### Decisions & Plan Deviations

- <lead decision or `spec over plan` deviation> — <reason>

### Verification

| Check | Scope | Result |
| --- | --- | --- |
| `<gate command>` | <steps run> | <pass summary> |
| CI deferred | <steps deferred to CI> | <pending in CI> |
| `oc-reviewer` | `base..HEAD` | <outcome / fixes> |

### Review Hot Spots & Next

- `<path or symbol>` — <trade-off or feedback focus>
- **Next**: <next action, e.g. merge PR, open PR from compare URL, push, or run `/oc-ship`; omit on draft PRs>

<Draft `change` PR/MR only: one short plain-prose sentence inviting the developer to archive once review is complete (pushing the archive commit and marking the PR/MR ready).>
````
