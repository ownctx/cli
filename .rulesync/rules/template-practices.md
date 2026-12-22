---
targets: ["*"]
description: "template practices: package/repository split, clean in-place customization, re-render workflow, and spec-driven authoring principles"
globs: [".rulesync/**"]
---

# template practices

- **`[package]` vs `[repository]` split**: carry any practice that holds for every project rendering
  `spec-driven` into `ownctx/catalog` (`official/rulesync/spec-driven/`), and keep in
  `.rulesync/rules/` only what belongs to `ownctx` itself (its code, its libraries, its workshop). Lessons
  `/oc-learn` writes follow the same split.
  <!-- evidence: the developer's "from now on", 2026-12-04, on the lessons of a template change; remove when: this
  repository stops rendering its context from spec-driven -->
- **Clean in-place customization of `.rulesync/**/oc-*`**:
  - Prefer project-owned rules in `.rulesync/rules/` first (zero upgrade conflicts). Customize rendered
    `oc-*` skills or subagents only for genuine `ownctx`-specific workflow needs.
  - Edit or delete lines directly **in place** where a rule lives so the file stays single-voiced and
    contradiction-free — never append a bottom `## Repo overrides` section contradicting earlier prose.
  - Place strictly orthogonal additions in their natural section (or before any `## Report` block), and keep
    YAML `description` untouched unless trigger routing changes.
- **Re-render and 3-way merge workflow**:
  - After updating `spec-driven` in `ownctx/catalog` (`official/rulesync/spec-driven`), build
    and sync with `npx vp pack`, `node dist/cli.mjs upgrade` (against `ownctx/catalog` `main`, or test locally
    with `node dist/cli.mjs install <catalog-checkout>/official/rulesync/spec-driven --yes --force --var prefix=oc --var worktreesFolder=.worktrees --var specsFolder=specs --mode rulesync --rulesync-install repo --harness <yours> --modules specs,hooks,worktree`),
    and `npm run context`.
  - Inspect every staged file in `.ownctx/conflicts/` before resolving and removing it, keep
    `.ownctx/bases/spec-driven.json` current, and verify intentional in-place customizations survive a second
    `upgrade` cleanly with zero conflicts or overwrites.
- **`spec-driven` authoring principles**:
  - **Always-on anti-bloat & progressive disclosure**: keep always-on context lean (enforced by
    `scripts/context-budget.ts`); inline short single-mode skills (`<200` lines), split only substantive
    (`≥50`-line) exclusive branches or dedicated personas into 2–3 modules max, cap reference links at 1 hop
    from `SKILL.md`, and write imperative state-gated load triggers instead of passive hints.
  - **Dedicated 2-reviewer architecture & double-locked adaptive loop**: split pre-build plan review
    (`{{prefix}}-plan-reviewer` / `oc-plan-reviewer`) from post-build diff review and brief-driven audits
    (`{{prefix}}-reviewer` / `oc-reviewer`) with mutually exclusive descriptions; keep human confirmation clear
    (two-stage plan confirm, explicit shipping presets), apply the double-locked localized Pass-2 skip (max 1
    skip) or `stronger · medium` Pass-2 delta with a 2-pass soft cap, route curation/spec audits to
    `stronger · medium`, and rely on deterministic gates over unbounded agent loops.
  - **Affirmative rubrics, bounded reads, and brief hygiene**: write affirmative criteria with concise *why*
    (no stacked/conflicting negative lists), enforce the 3-tier implementer read boundary + binary escalation +
    `Budget-Checkpoint / Clean-Handoff` (resolved autonomously by the lead on recoverable stops), and eliminate
    multi-line brief↔subagent duplication while pinning at most 3 ultra-terse recency invariants (~35–50 tokens)
    at the bottom of implementer briefs.
  - **`PostToolUse`-only hooks & cross-stack purity**: keep `[package]` free of JS/TS/Node/GitHub/`rulesync`/
    `ownctx` leaks, ship no `Stop` hooks, reference the project rule through `partials/project-rule.liquid`,
    and strictly gate all module-specific prose and variables in Liquid.
