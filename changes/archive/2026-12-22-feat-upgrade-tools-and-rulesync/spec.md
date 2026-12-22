# upgrade-tools-and-rulesync — spec

## Problem

Nine `devDependencies` in `ownctx/cli` (`rulesync` `50.0.0`, `vite-plus` `1.10.0`, `typescript` `7.0.2`,
`knip` `6.56.0`, `markdownlint-cli2` `0.24.2`, `rollup-plugin-license` `3.7.2`,
`@angular-devkit/core` and `@angular-devkit/schematics` `22.3.1`, and `liquidjs` `10.31.0`) and two
release GitHub Actions (`actions/create-github-app-token`, `googleapis/release-please-action`) are behind
their latest releases. Adopting `rulesync` `53.1.0` adds four new target IDs (`freehand`, `rovo`,
`traecn`, `warpfactory`), a new global tool-home environment variable (`FREEHAND_HOME`), and
`generate --strict`, while `vite-plus` `1.11.1` fixes security advisories and requires matching CI pins.
At the same time, user-scope empty-folder pruning still maintains a hardcoded per-harness directory list
(`~/.claude`, `~/.codex`, ...) that lags new Rulesync targets, and the repository needs its thin-orchestrator,
two-contract Rulesync philosophy codified in one authoritative rule so future upgrades stay minimal and
never couple `[package]` to a specific Rulesync version.

No existing living capability contract under `specs/` changes behaviorally (the user-scope root
protection in `specs/reconcile-and-upgrade/spec.md` and format suggestions in
`specs/templates-and-catalogs/spec.md` already match generic user-root protection and additive Rulesync
target completion), so no `# Delta for <capability>` section is required.

## Requirements

### Upgrade npm tools, Rulesync pin, and generated package tables (`[repository]` & `[package]`)

- Scenario: Outdated npm devDependencies upgraded while keeping `@types/node` on 24.x
  - WHEN `package.json` and `package-lock.json` are updated to `rulesync@53.1.0`, `vite-plus@1.11.1`,
    `typescript@7.1.2`, `knip@6.57.0`, `markdownlint-cli2@0.25.0`, `rollup-plugin-license@3.8.0`,
    `@angular-devkit/core@22.3.2`, `@angular-devkit/schematics@22.3.2`, and `liquidjs@10.31.1` while
    keeping `@types/node` pinned to `24.19.5`
  - THEN `npm ci`, `vp check`, `vp run pack` (zero runtime `dependencies`), and the Node floor check
    (`refusingNode` against `>=24.15.0`) succeed with zero regressions.

- Scenario: Generated target table and manifest JSON Schema include the 4 new Rulesync 53.1.0 targets
  - WHEN `npm run docs:write` and the JSON Schema snapshot update run against installed `rulesync@53.1.0`
  - THEN `src/core/harnesses.generated.ts` (`RULESYNC_TARGETS`) and `schemas/manifest.json` (and any
    generated docs updated by `scripts/docs.ts`) include `freehand`, `rovo`, `traecn`, and `warpfactory`
    (90 canonical targets total), and `vp run docs:check` plus schema tests pass.

### Replace hardcoded user-root harness list with generic protection and add `FREEHAND_HOME` (`[package]`)

- Scenario: User-scope resolution and isolation honor `FREEHAND_HOME`
  - WHEN `FREEHAND_HOME` is set in the environment during user-scope global output resolution or isolated
    Rulesync dry-runs
  - THEN `TOOL_HOME_ENV_VARS` includes `FREEHAND_HOME`, `resolveGlobalOutputPaths` resolves existing
    global outputs under `$FREEHAND_HOME` before `homedir()`, and `isolatedGlobalEnv` isolates
    `$FREEHAND_HOME` into a scratch directory.

- Scenario: User-scope empty-folder pruning protects `$HOME` and arbitrary direct child harness roots generically while pruning empty `~/.rulesync` and leaving project-scope pruning untouched
  - WHEN dropped user-scope outputs or user-scope uninstalled template files leave nested folders empty
    under `$HOME/.<any-harness>/...` (such as `~/.claude`, `~/.freehand`, `~/.rovo`, or any future harness
    folder, even when `$HOME` carries a trailing slash), a configured tool-home env dir, or
    `$XDG_CONFIG_HOME`, OR when removing the last user-scope `rulesync` template leaves `~/.rulesync` empty
  - THEN empty nested subdirectories (depth >= 2 under `$HOME`) and an emptied `~/.rulesync` are pruned,
    while `$HOME`, every other direct child directory of `$HOME`, configured tool-home directories, and
    `$XDG_CONFIG_HOME` are never deleted (with no hardcoded per-harness folder allowlist in
    `src/core/generated-clean.ts`), AND project-scope uninstall (`scope === "project"`) applies no
    user-scope `$HOME` root protection.

### Sync CI tool pins, release Actions, and strict context-budget generation (`[repository]`)

- Scenario: CI and release workflows pin Vite+ 1.11.1 and updated release Actions with refreshed `actions.lock`
  - WHEN `.github/workflows/ci.yml` and `.github/workflows/release.yml` pin `setup-vp` `version: "1.11.1"`,
    and `.github/workflows/release.yml` bumps `actions/create-github-app-token` to `v3.5.0` and
    `googleapis/release-please-action` to `v5.0.4` with `.github/workflows/actions.lock` regenerated via
    `gh actions-lock`
  - THEN `zizmor .github/workflows/` passes with zero findings and `actions.lock` matches every `uses:` ref.

- Scenario: Context budget check runs `rulesync generate --strict` for `antigravity-cli`
  - WHEN `node scripts/context-budget.ts` runs against `rulesync@53.1.0`
  - THEN `rulesync generate --strict --targets antigravity-cli --output-roots <scratch>` succeeds without
    skipping any feature in `rulesync.jsonc`, always-on lines stay at or below 150, and
    `rulesync doctor --strict` passes.

### Codify two-contract Rulesync philosophy and refresh library rules (`[repository]`)

- Scenario: Two-contract Rulesync philosophy and lightweight upgrade checklist live in one authoritative source with concise pointers
  - WHEN a contributor or agent reads `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/project.md`
    (rendered into `AGENTS.md`), and `CONTRIBUTING.md`
  - THEN `.rulesync/rules/lib-rulesync.md` serves as the single authoritative source defining (1) `ownctx`'s
    minimal wire-contract floor (CLI subcommands invoked, `generate --json` plan v4, `import --json`,
    safety config keys, fenced markers — kept minimal with zero version-gated feature branches), (2)
    template-owned domain compatibility (`manifest.rulesync`, features, targets, optional Rulesync config
    keys — never reimplemented or over-verified by `ownctx`, with `RULESYNC_TARGETS` /
    `schemas/manifest.json` staying non-blocking completion metadata), and (3) the compact Rulesync upgrade
    checklist; while `.rulesync/rules/project.md` (`## Practices`) and `CONTRIBUTING.md` § Glossary
    (`rulesync` bullet) each keep a single concise sentence pointing to `.rulesync/rules/lib-rulesync.md`
    without duplicating the checklist or contract details.

- Scenario: Library rules reflect verified Rulesync 53.1.0 and Vite+ 1.11 behavior
  - WHEN `.rulesync/rules/lib-rulesync.md` pitfalls are re-verified against `rulesync@53.1.0` in scratch
    (including Arch 2B `.gitignore` stripping, `NODE_ENV=test`, and v52.0.0 `antigravity-cli` rule
    flattening) and `.rulesync/rules/lib-vite-plus.md` + `.rulesync/rules/project.md` are updated for
    Vite+ `1.11` and re-rendered via `npm run context`
  - THEN `AGENTS.md`, `vp run context:budget`, `vp run markdownlint`, and `vp run spellcheck` all pass.

## Non-goals

- Adding version-specific Rulesync capability guards (`rulesync-capabilities.ts`) or exposing a
  Rulesync-backed `--harness` / `--strict` check inside `[package]` `ownctx validate` — `ownctx` is a thin
  orchestrator that never reimplements or over-verifies Rulesync features; templates own compatibility with
  their declared `manifest.rulesync` range.
- Enabling `rulesync generate --strict` in `[package]` `install`/`upgrade`/`local` or in `npm run context`
  (many targets legitimately render only a subset of features).
- Writing optional Rulesync config keys (such as `preserveUnownedSkills: string[]`) by default or wrapping
  Rulesync's programmatic `watch()` API.
- Refactoring unrelated internal Rulesync coupling noted by the audit (`PROBE_FEATURES`, `plan.version !== 4`
  error wording, or `SHARED_FEATURES` / global config deduplication) — deferred to a dedicated stacked
  follow-up change.
- Bumping `@types/node` to `26.x` (must stay on `24.x` to enforce `engines.node >=24.15.0`).
- Hand-editing `.ownctx/record.json` (`"rulesync": "50.0.0"`) or unit-test dummy semver literals
  (`"45.0.0"`, `"48.1.0"`, `"50.0.0"`), which stay untouched as provenance and version-independence proof.

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Outdated npm devDependencies upgraded while keeping `@types/node` on 24.x | `vp check && vp run pack && npx vp test run --project e2e test/e2e/package.test.ts` |
| Generated target table and manifest JSON Schema include the 4 new Rulesync 53.1.0 targets | `vp run docs:check && npx vp test run --project core src/core/schemas/json-schema.test.ts src/engines/rulesync/ test/docs-schemas.test.ts` |
| User-scope resolution and isolation honor `FREEHAND_HOME` | `npx vp test run --project core src/core/generated.test.ts` |
| User-scope empty-folder pruning protects `$HOME` and arbitrary direct child harness roots generically while pruning empty `~/.rulesync` and leaving project-scope pruning untouched | `npx vp test run --project core src/core/generated.test.ts src/features/uninstall/uninstall-project.test.ts` |
| CI and release workflows pin Vite+ 1.11.1 and updated release Actions with refreshed `actions.lock` | `zizmor .github/workflows/` + read of `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/actions.lock` |
| Context budget check runs `rulesync generate --strict` for `antigravity-cli` | `node scripts/context-budget.ts` |
| Two-contract Rulesync philosophy and lightweight upgrade checklist live in one authoritative source with concise pointers | read of `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/project.md`, `CONTRIBUTING.md`, `AGENTS.md` |
| Library rules reflect verified Rulesync 53.1.0 and Vite+ 1.11 behavior | `vp run context:budget && vp run markdownlint && vp run spellcheck` |
