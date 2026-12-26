---
type: feat
status: approved
summary: Upgrade rulesync 56.0.0, vite-plus 1.12.0, diff 10.0.1, knip 6.58.0, and setup-vp v1.23.2, and support DSH_HOME and KIMCHI_CODING_AGENT_DIR in user scope.
paths: [package.json, src/core/generated.ts, src/core/harnesses.generated.ts, src/features/rulesync/rulesync-reconcile-copies.ts, schemas/manifest.json, .github/workflows/, .rulesync/rules/]
topics: [rulesync, vite-plus, dependencies, diff, knip, kimchi, dsh, user-scope, ci]
---

# upgrade-rulesync-and-deps

## Summary

Upgrades four outdated `devDependencies` (`rulesync@56.0.0`, `vite-plus@1.12.0`, `diff@10.0.1`,
`knip@6.58.0`) while keeping `@types/node` pinned on `24.19.5` and zero runtime `dependencies`,
regenerating `src/core/harnesses.generated.ts`, `schemas/manifest.json`, and `docs/templates/manifest.md`
for Rulesync 56.0.0's `kimchi` target (91 targets total). Adds user-scope support for `DSH_HOME` and
`KIMCHI_CODING_AGENT_DIR` (honoring Rulesync's `KIMCHI_CODING_AGENT_DIR_DERIVED` guard across global
output resolution, root protection, and isolated dry-runs), upgrades `voidzero-dev/setup-vp` in CI and
release workflows to `v1.23.2` with `version-file: package.json` and a refreshed `actions.lock`, and
re-verifies `.rulesync/rules/lib-rulesync.md`, `lib-vite-plus.md`, and `project.md`.

## Approach

- **Shared `configuredToolHomeEntries` helper with `KIMCHI_CODING_AGENT_DIR_DERIVED` guard** — placed in
  `src/core/generated.ts` and reused by both `configuredToolHomes` and `isolatedGlobalEnv` in
  `src/features/rulesync/rulesync-reconcile-copies.ts`, keeping downward-only layer imports and matching
  Rulesync's `getKimchiAgentDir()` without duplicating derived-marker logic. `isolatedGlobalEnv` clears
  both `KIMCHI_CODING_AGENT_DIR` and `KIMCHI_CODING_AGENT_DIR_DERIVED` before applying active overrides so
  derived host markers never leak into or suppress isolated dry-runs.
- **Keep thin-orchestrator boundary (skip Rulesync v55 `generate --dry-run --diff`)** — preserves
  `ownctx`'s bundled `diff@10.0.1` ownership and avoids Rulesync's documented risk of exposing MCP or
  shared-config secrets in diff logs.
- **Keep `@types/node` at `24.19.5`** — enforces the `engines.node >=24.15.0` API floor at type-check
  time rather than upgrading to `26.x`.
- **Use `version-file: package.json` in `setup-vp@v1.23.2`** — eliminates manual Vite+ version pins in
  `.github/workflows/ci.yml` and `release.yml`, resolving the locked version directly from
  `package.json` + `package-lock.json`.

## Review

- `src/core/generated.ts`, `src/features/rulesync/rulesync-reconcile-copies.ts`,
  `src/core/generated.test.ts`, and `src/features/rulesync/rulesync-reconcile-global.test.ts` — verify
  `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` handling, `KIMCHI_CODING_AGENT_DIR_DERIVED` non-override
  filtering, and live isolated dry-run mapping.
- `.github/workflows/ci.yml`, `.github/workflows/release.yml`, and `.github/workflows/actions.lock` —
  verify `setup-vp@v1.23.2` and `version-file: package.json` migration.
- `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`, and `.rulesync/rules/project.md`
  — verify Rulesync 56.0.0 / Vite+ 1.12 updates and preserved provenance (`.ownctx/record.json` untouched).

## Verification

- `zizmor .github/workflows/` passed with zero findings after regenerating `.github/workflows/actions.lock`
  via `gh actions-lock`.
- Rulesync 56.0.0 pitfalls in `.rulesync/rules/lib-rulesync.md` (`gitignoreDestination: "gitexclude"`,
  `NODE_ENV=test`, `antigravity-cli` rule flattening and hooks, `generate --strict`, and refused writes /
  symlink escapes exiting `1`) were re-verified in scratch directories against installed `rulesync@56.0.0`.
