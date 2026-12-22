# RuleSync `--strict` adoption & version-independent upgrade strategy — research

Verified 2026-12-22 against `src/commands/validate.ts`, `src/commands/program-authoring.ts`,
`src/features/validate/validate-template.ts`, `src/features/validate/validate-dry-render.ts`,
`src/engines/rulesync/rulesync-validate.ts`, `src/features/rulesync/rulesync-render-validate.ts`,
`src/features/rulesync/rulesync-plan.ts`, `scripts/context-budget.ts`, `.ownctx/record.json`,
and `rulesync@53.1.0/dist`.

## 1. Adopting `rulesync generate --strict` (v53.1.0)

### Where `--strict` does NOT belong
- **`install` / `upgrade` / `local` / `module` (`checkedRender` & `rulesyncPostWrite`)**: end-users
  intentionally install cross-harness templates (shipping `rules`, `skills`, `subagents`, `commands`,
  `hooks`, etc.) for target mixes like `claudecode,agentsmd` where some targets only render a subset of
  features. Enabling `--strict` there would block valid installations.
- **`npm run context` (`package.json`)**: runs against each developer's personal `rulesync.local.jsonc`,
  whose targets may not support all 5 features in `cli/rulesync.jsonc`.

### Where `--strict` DOES belong
1. **`[repository]` — `scripts/context-budget.ts`**: explicitly targets `antigravity-cli` with
   `cli/rulesync.jsonc`'s 5 features (`rules`, `skills`, `subagents`, `commands`, `hooks`), all 5 of which
   `antigravity-cli` supports in project scope (`rulesync@53.1.0/dist`). Adding `--strict` pairs with
   `rulesync doctor --strict` (line 72) to fail CI if any feature is silently skipped.
2. **`[package]` — `ownctx validate [path]` (opt-in via `--harness <ids>`)**:
   - Currently `ownctx validate` is synchronous and zero-external-binary (manifest, Liquid, variables,
     modules, collisions, in-memory dry render) and already has `--strict` ("Treat warnings as validation
     failures").
   - Adding optional `--harness <ids>` on `ownctx validate [path]` keeps default `ownctx validate`
     unchanged (100% offline/fast) while giving `rulesync`-format template authors a real Rulesync
     compatibility check against their target harnesses:
     - Renders the template in memory across declared scopes/modules, extracts `shippedFeatures(rendered)`
       only (not default `FEATURES`), and runs `rulesync generate --dry-run --json` in a temp folder.
     - Uses a capability guard (never blindly passing `--strict` to older Rulesync versions):
       - When installed Rulesync supports `generate --strict` (`>= 53.1.0`): passes `--strict`, parses
         `error.details.skippedTargets` (`{ target, feature, reason }`), and reports each skipped pair as a
         structured `TARGET_FEATURE_SKIPPED` diagnostic (`warning` by default; promoted to error by
         `ownctx validate --strict`).
       - When installed Rulesync is older (`< 53.1.0`): still runs `generate --dry-run --json` to validate
         Rulesync syntax/schemas and emits a `RULESYNC_STRICT_UNSUPPORTED` warning instead of failing with
         `unknown option '--strict'`.

## 2. Version-independent Rulesync upgrade strategy

1. **Strict `[repository]` pin vs `[package]` runtime split**:
   - `package.json` `devDependencies.rulesync` pins the tested/table-generation version for `[repository]`.
   - `.ownctx/record.json` holds provenance from the last `ownctx` install/upgrade (like `"ownctx": "0.1.0"`);
     do not hand-edit it on tool bumps.
   - Unit-test dummy semver strings (`"45.0.0"`, `"48.1.0"`, `"50.0.0"`) stay varied on purpose to prove
     version independence.
2. **Three-tier adaptation model in `[package]`**:
   - **Tier 1 — Dynamic discovery first** (already used: `probeTargetPaths`, lowercase-only `rulesync-targets.ts`,
     unknown-kind pass-through in `rulesync-kinds.ts`, shape inference in `rulesync-shared.ts`).
   - **Tier 2 — Non-blocking additive tables** updated on bumps (`RULESYNC_TARGETS` via `npm run docs:write`,
     `TOOL_HOME_ENV_VARS`, `protectedUserRoots`, `OWNCTX_CONFIG_KEYS`).
   - **Tier 3 — Capability-guarded optional features** centralized in one engine module
     (`src/engines/rulesync/rulesync-capabilities.ts`) so new CLI flags (like `generate --strict`) are only
     passed when the host's installed Rulesync supports them, with graceful degradation on older copies.
3. **Never write new optional `rulesync.jsonc` keys by default** unless required for every host; preserve
   user-added values via `...rest` (e.g. `preserveUnownedSkills: string[]`).
4. **Repeatable upgrade checklist** codified in `.rulesync/rules/lib-rulesync.md` and `CONTRIBUTING.md`:
   diff `dist/` contracts (`ALL_TOOL_TARGETS`, `ALL_FEATURES`, `PLAN_VERSION`, `ConfigParamsSchema`, CLI
   flags, `SHARED_USER_MANAGED_CONFIG_PATHS`, `*_HOME`/`*_DIR` env vars, `engines.node`) → verify backward
   compatibility & `refusingNode()` → regenerate `npm run docs:write` & additive tables → gate new flags via
   `rulesync-capabilities.ts` → re-verify `lib-rulesync.md` pitfalls in scratch → `npm run context` + `npm run gate`.
