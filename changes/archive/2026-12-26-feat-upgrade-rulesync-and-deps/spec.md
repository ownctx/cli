# upgrade-rulesync-and-deps — spec

## Problem

Four `devDependencies` in `ownctx/cli` (`rulesync` `53.1.0`, `vite-plus` `1.11.1`, `diff` `9.0.0`, and `knip`
`6.57.0`) and `voidzero-dev/setup-vp` (`v1.23.1`) in the CI/release workflows are behind their latest
releases. Upgrading `rulesync` to `56.0.0` adds the `kimchi` target and two new global tool-home
environment variables (`DSH_HOME` and `KIMCHI_CODING_AGENT_DIR`, the latter ignored when equal to
`KIMCHI_CODING_AGENT_DIR_DERIVED`), while `diff` `10.0.1` speeds up and slims down the bundled unified-diff
engine in `dist/`, and `vite-plus` `1.12.0` + `setup-vp@v1.23.2` bring a high-severity security fix
(`GHSA-wjh6-3hx9-jchm`), faster cached `vp run` tasks, stable `tsrs` `7.1.0`, and lockfile-backed
`version-file: package.json` resolution in CI.

No existing living capability contract under `specs/` changes behaviorally (user-scope global output
tracking/protection in `specs/init-and-modes/spec.md` and `specs/reconcile-and-upgrade/spec.md`, diff output
in `specs/reconcile-and-upgrade/spec.md`, and additive target completion in `specs/templates-and-catalogs/spec.md`
already cover these generically), so no `# Delta for <capability>` section is required.

## Requirements

### Upgrade outdated npm dependencies, bundled `diff`, and generated Rulesync tables (`[repository]` & `[package]`)

- Scenario: Outdated npm devDependencies upgraded while keeping `@types/node` on 24.x
  - WHEN `package.json` and `package-lock.json` are updated to `rulesync@56.0.0`, `vite-plus@1.12.0`,
    `diff@10.0.1`, and `knip@6.58.0` while keeping `@types/node` pinned to `24.19.5`
  - THEN `vp check`, `vp run knip`, `vp run pack` (updating `dist/THIRD-PARTY-LICENSES.md` with zero
    runtime `dependencies`), the diff unit tests, and the Node floor check (`refusingNode` against
    `>=24.15.0`) all pass with zero regressions.

- Scenario: Generated target table, docs, and manifest JSON Schema include Rulesync 56.0.0's `kimchi` target
  - WHEN `npm run docs:write` (two passes) and the JSON Schema snapshot update run against installed
    `rulesync@56.0.0` (adding any non-English new target ID to `cspell.json` if required by `spellcheck`)
  - THEN `src/core/harnesses.generated.ts` (`RULESYNC_TARGETS`), `docs/templates/manifest.md`, and
    `schemas/manifest.json` (`format.anyOf[0].enum`) include `kimchi`, and `vp run docs:check`,
    `vp run spellcheck`, schema tests, and Rulesync engine tests pass.

### Honor `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` (with derived-marker guard) in user scope (`[package]`)

- Scenario: User-scope resolution and isolation honor `DSH_HOME` and active `KIMCHI_CODING_AGENT_DIR`
  - WHEN `DSH_HOME` or an overridden `KIMCHI_CODING_AGENT_DIR` (distinct from
    `KIMCHI_CODING_AGENT_DIR_DERIVED`) is set during user-scope global output resolution, root protection,
    or isolated Rulesync dry-runs
  - THEN `TOOL_HOME_ENV_VARS` includes both `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR`,
    `resolveGlobalOutputPaths` resolves existing global outputs under those directories before `homedir()`,
    `isProtectedUserRoot` protects them from empty-folder pruning, and `isolatedGlobalEnv` isolates them
    into scratch directories (clearing `KIMCHI_CODING_AGENT_DIR_DERIVED` in the child env so Rulesync
    honors the isolated override) and maps generated outputs back to the real tool-home path.

- Scenario: Derived `KIMCHI_CODING_AGENT_DIR` matching `KIMCHI_CODING_AGENT_DIR_DERIVED` is ignored as a non-override
  - WHEN `KIMCHI_CODING_AGENT_DIR` equals `KIMCHI_CODING_AGENT_DIR_DERIVED` in the environment
  - THEN `configuredToolHomes` and `resolveGlobalOutputPaths` do not treat `KIMCHI_CODING_AGENT_DIR` as an
    active override (falling back to `homedir()`), and `isolatedGlobalEnv` neither adds it to `toolDirMap`
    nor leaks it into the isolated Rulesync child process (clearing both variables to `""` so Rulesync
    writes under the fake home directory).

### Upgrade `setup-vp` in CI/release workflows to `v1.23.2` with `version-file: package.json` (`[repository]`)

- Scenario: CI and release workflows resolve Vite+ from `package.json` via `setup-vp@v1.23.2` with refreshed `actions.lock`
  - WHEN `.github/workflows/ci.yml` and `.github/workflows/release.yml` update `voidzero-dev/setup-vp` to
    `v1.23.2`, replace hardcoded `version: "1.11.1"` with `version-file: package.json`, and regenerate
    `.github/workflows/actions.lock` via `gh actions-lock`
  - THEN `zizmor .github/workflows/` passes with zero findings and `.github/workflows/actions.lock` locks
    `voidzero-dev/setup-vp@v1.23.2`.

### Re-verify library rules and regenerate local context for Rulesync 56.0.0 and Vite+ 1.12 (`[repository]`)

- Scenario: Library rules and local context reflect verified Rulesync 56.0.0 and Vite+ 1.12.0 behavior
  - WHEN `.rulesync/rules/lib-rulesync.md` pitfalls are re-verified against `rulesync@56.0.0` in scratch
    (including `--strict`, refused writes / symlink escapes exiting `1`, Arch 2B `.gitignore`,
    `NODE_ENV=test`, and `antigravity-cli` hooks/flattening) and updated with the new `verified` date,
    `.rulesync/rules/lib-vite-plus.md` and `.rulesync/rules/project.md` are updated for Vite+ `1.12`, and
    `npm run context` regenerates `AGENTS.md` and `.agents/`
  - THEN `AGENTS.md`, `vp run context:budget` (running `rulesync generate --strict` and `rulesync doctor --strict`),
    `vp run markdownlint`, and `vp run spellcheck` all pass.

## Non-goals

- Bumping `@types/node` to `26.x` — must stay on `24.19.5` to enforce `engines.node >=24.15.0`.
- Integrating Rulesync v55's `rulesync generate --dry-run --diff` / `--check --diff` into `ownctx` —
  preserves the thin-orchestrator boundary and avoids leaking MCP/shared-config secrets in diff logs.
- Implementing or validating Rulesync v54–v56 target-specific domain features (`dsh` hooks, `kiro` sandbox,
  `codexcli` permissions, `factorydroid` models, `hermesagent` permissions, etc.) — owned by templates and
  Rulesync per `.rulesync/rules/lib-rulesync.md`.
- Adding `~/` tilde expansion to `configuredToolHomes` for `DEEPAGENTS_HOME`/`DSH_HOME`/`KIMCHI_CODING_AGENT_DIR`
  beyond existing `resolve(value)` behavior — not requested and outside this upgrade's scope.
- Hand-editing `.ownctx/record.json` (`"rulesync": "53.1.0"`) or unit-test dummy semver literals, which stay
  untouched as provenance and version-independence proof.
- Syncing `ownctx/templates` (`spec-driven` is already at `main` HEAD `472eaf6`).

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Outdated npm devDependencies upgraded while keeping `@types/node` on 24.x | `vp check && vp run knip && vp run pack && npx vp test run --project core src/core/diff.test.ts && npx vp test run --project e2e test/e2e/package.test.ts` |
| Generated target table, docs, and manifest JSON Schema include Rulesync 56.0.0's `kimchi` target | `vp run docs:check && vp run spellcheck && npx vp test run --project core src/core/schemas/json-schema.test.ts src/engines/rulesync/ test/docs-schemas.test.ts` |
| User-scope resolution and isolation honor `DSH_HOME` and active `KIMCHI_CODING_AGENT_DIR` | `npx vp test run --project core src/core/generated.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts` |
| Derived `KIMCHI_CODING_AGENT_DIR` matching `KIMCHI_CODING_AGENT_DIR_DERIVED` is ignored as a non-override | `npx vp test run --project core src/core/generated.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts` |
| CI and release workflows resolve Vite+ from `package.json` via `setup-vp@v1.23.2` with refreshed `actions.lock` | `zizmor .github/workflows/` + read of `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/actions.lock` |
| Library rules and local context reflect verified Rulesync 56.0.0 and Vite+ 1.12.0 behavior | `npm run context && vp run context:budget && vp run markdownlint && vp run spellcheck` + read of `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`, `.rulesync/rules/project.md`, `AGENTS.md` |
