---
type: feat
status: approved
summary: Upgrade devDependencies to rulesync 53.1.0 and vite-plus 1.11.1, generalize user-root pruning with FREEHAND_HOME, sync CI pins, and codify two-contract Rulesync rules.
paths: [package.json, src/core/generated.ts, src/core/generated-clean.ts, src/features/uninstall/uninstall-project.ts, .github/workflows/, scripts/context-budget.ts, .rulesync/rules/]
topics: [rulesync, vite-plus, dependencies, user-root-pruning, freehand, context-budget, ci]
---

# upgrade-tools-and-rulesync

## Summary

Upgrades nine outdated `devDependencies` (`rulesync@53.1.0`, `vite-plus@1.11.1`, `typescript@7.1.2`,
`knip@6.57.0`, `markdownlint-cli2@0.25.0`, `rollup-plugin-license@3.8.0`, `@angular-devkit/core` and
`@angular-devkit/schematics@22.3.2`, `liquidjs@10.31.1`) while keeping `@types/node` pinned on `24.19.5`,
and adds the four new Rulesync 53.1.0 targets (`freehand`, `rovo`, `traecn`, `warpfactory`, 90 total)
to generated tables, `schemas/manifest.json`, and docs. Replaces the hardcoded per-harness user-root
pruning allowlist with generic `$HOME` direct-child protection (`isProtectedUserRoot`) plus
`FREEHAND_HOME` support, enables `rulesync generate --strict` in `scripts/context-budget.ts`, refreshes
CI Vite+ and release Action pins (`actions.lock`), and codifies the two-contract Rulesync
thin-orchestrator boundary in `.rulesync/rules/lib-rulesync.md`.

## Approach

- **Generic `$HOME` direct-child protection instead of a per-harness folder list** — `isProtectedUserRoot`
  protects normalized `$HOME`, every direct child of `$HOME`, configured tool-home env dirs, and
  `$XDG_CONFIG_HOME`, eliminating per-release allowlist maintenance while `uninstall-project.ts` gates
  protection to `scope === "user"` and still allows pruning an emptied `~/.rulesync`.
- **Keep `rulesync generate --strict` in `[repository]` only** — enabled in `scripts/context-budget.ts`
  for `antigravity-cli`, but deliberately omitted from `[package]` CLI commands and `ownctx validate`
  because many targets legitimately render a subset of features and templates own compatibility with their
  declared `manifest.rulesync` range.
- **Keep `@types/node` at `24.19.5` (not `26.x`)** — preserves compile-time enforcement of the
  `engines.node >=24.15.0` API floor.
- **Single source of truth for Rulesync boundary and upgrade checklist** — codified once in
  `.rulesync/rules/lib-rulesync.md` with one-sentence pointers in `.rulesync/rules/project.md` and
  `CONTRIBUTING.md`, leaving `.ownctx/record.json` provenance and varied unit-test semver literals
  untouched.

## Review

- `src/core/generated.ts`, `src/core/generated-clean.ts`, `src/core/files.ts`, and
  `src/features/uninstall/uninstall-project.ts` — verify trailing-slash `$HOME` normalization,
  generic direct-child protection, emptied `~/.rulesync` pruning, and isolation from project-scope
  uninstall.
- `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`, `.rulesync/rules/project.md`,
  and `CONTRIBUTING.md` — check single-source wording and two-contract boundary clarity.
- `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/actions.lock`, and
  `scripts/context-budget.ts` — check Vite+ `1.11.1` pins, release Action bumps, and `--strict` budget
  generation.

## Verification

- `zizmor .github/workflows/` passed with zero findings after regenerating `.github/workflows/actions.lock`
  via `gh actions-lock`.
- Rulesync 53.1.0 pitfalls in `.rulesync/rules/lib-rulesync.md` (tracked `.gitignore` stripping under
  `gitignoreDestination: "gitexclude"`, `NODE_ENV=test`, and `antigravity-cli` rule flattening) were
  re-verified in a scratch directory against installed `rulesync@53.1.0`.
