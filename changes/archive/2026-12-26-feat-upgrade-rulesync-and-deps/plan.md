# upgrade-rulesync-and-deps — plan

Status: shipped 2026-12-26 · Lane: change
Base: `main` @ e9bf145 · Branch: `feat/upgrade-rulesync-and-deps`
Models: stronger = Gemini Neon; faster = Gemini Helium · Approvals: commit, push, PR
Language: French

## Resume
- Read first: `spec.md`, then this file's tasks and decision log.
- Done: framing, upstream release research, code map, spec, plan, Pass-1 `oc-plan-reviewer` review (clean), Stage 2 confirmation (`commit, push, PR`), Task #1 (`rulesync` `56.0.0`, `vite-plus` `1.12.0`, `diff` `10.0.1`, `knip` `6.58.0`, regenerated `RULESYNC_TARGETS` + `schemas/manifest.json` + `docs/templates/manifest.md`), Task #2 (`DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` with derived guard), Task #3 (`setup-vp@v1.23.2` with `version-file: package.json` + refreshed `actions.lock`), Task #4 (re-verified `lib-rulesync.md` for `56.0.0`, updated `lib-vite-plus.md` & `project.md` for `1.12`, regenerated local context), final whole-change `oc-reviewer` review (clean), full cached `npm run gate` (`9 passed (7 replayed), 0 failed, 0 skipped`), and `digest.md`.
- Next: Human review and `/oc-ship` archive
- Step: archive

## Tasks
| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Upgrade npm devDependencies (`rulesync`, `vite-plus`, `diff`, `knip`) and regenerate Rulesync tables & schemas | done | `package.json`, `package-lock.json`, `src/core/harnesses.generated.ts`, `schemas/manifest.json`, `docs/templates/manifest.md`, `docs/reference.md` (if changed), `cspell.json` (if needed), `vite.config.ts` (if needed) | — | `vp run docs:check && vp check && vp run knip && vp run spellcheck && vp run pack && npx vp test run --project core src/core/schemas/json-schema.test.ts src/core/diff.test.ts src/engines/rulesync/ test/docs-schemas.test.ts && npx vp test run --project e2e test/e2e/package.test.ts` | stronger · medium |
| 2 | Add `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` (with `KIMCHI_CODING_AGENT_DIR_DERIVED` guard) to user-scope tool-home resolution & isolation | done | `src/core/generated.ts`, `src/features/rulesync/rulesync-reconcile-copies.ts`, `src/core/generated.test.ts`, `src/features/rulesync/rulesync-reconcile-global.test.ts` | #1 | `npx vp test run --project core src/core/generated.test.ts src/features/rulesync/rulesync-reconcile-global.test.ts` | faster · high |
| 3 | Upgrade `voidzero-dev/setup-vp` to `v1.23.2` with `version-file: package.json` and refresh `actions.lock` | done | `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/actions.lock` | #1 | `zizmor .github/workflows/` + read of workflows and `actions.lock` | faster · medium |
| 4 | Re-verify Rulesync 56.0.0 & Vite+ 1.12 library rules, update project rule, and regenerate local context | done | `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`, `.rulesync/rules/project.md`, `AGENTS.md` | #1, #2, #3 | `npm run context && vp run context:budget && vp run markdownlint && vp run spellcheck` | faster · high |

### #1 Upgrade npm devDependencies (`rulesync`, `vite-plus`, `diff`, `knip`) and regenerate Rulesync tables & schemas
- **Scenarios**: `Outdated npm devDependencies upgraded while keeping @types/node on 24.x`, `Generated target table, docs, and manifest JSON Schema include Rulesync 56.0.0's kimchi target`
- **Anchors**: `package.json:63-91`, `vite.config.ts:10-46`, `config/lint.ts:108-252`, `scripts/rulesync-tables.ts:1-23`, `scripts/docs.ts:1-45`, `src/core/harnesses.generated.ts:1-96`, `src/core/schemas/json-schema.test.ts:1-24`, `src/core/diff.ts:1-51`, `src/core/diff.test.ts:1-57`, `cspell.json:27-162`, `test/e2e/package.test.ts:100-120`, `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`
- **Deliverables**:
  - Update `devDependencies` in `package.json` and regenerate `package-lock.json` via `npm install`: `rulesync` `53.1.0`→`56.0.0`, `vite-plus` `1.11.1`→`1.12.0`, `diff` `9.0.0`→`10.0.1`, `knip` `6.57.0`→`6.58.0`. Keep `@types/node` at `24.19.5`.
  - Run `npm run docs:write` twice (per `.rulesync/rules/lib-rulesync.md` Upgrade checklist step 2) so `src/core/harnesses.generated.ts` and `docs/templates/manifest.md` pick up `kimchi` (90 → 91 targets).
  - Update `schemas/manifest.json` snapshot via `npx vp test run --project core src/core/schemas/json-schema.test.ts -u` and confirm only `"kimchi"` was added to `format.anyOf[0].enum`.
  - Add `"kimchi"` (or any newly flagged target ID) to `cspell.json` only if `vp run spellcheck` flags it.
  - Run `vp check`, `vp run knip`, `vp run pack` (updating `dist/THIRD-PARTY-LICENSES.md` for `diff@10.0.1`, adjusting `vite.config.ts` only if `vp pack` or `vite-plus@1.12.0` requires it), `src/core/diff.test.ts`, `src/engines/rulesync/`, `test/docs-schemas.test.ts`, and `test/e2e/package.test.ts` (including `refusingNode` against `24.15.0`).

### #2 Add `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` (with `KIMCHI_CODING_AGENT_DIR_DERIVED` guard) to user-scope tool-home resolution & isolation
- **Scenarios**: `User-scope resolution and isolation honor DSH_HOME and active KIMCHI_CODING_AGENT_DIR`, `Derived KIMCHI_CODING_AGENT_DIR matching KIMCHI_CODING_AGENT_DIR_DERIVED is ignored as a non-override`
- **Anchors**: `src/core/generated.ts:12-21,59-93`, `src/core/generated-clean.ts:120-143`, `src/features/rulesync/rulesync-reconcile-copies.ts:35-67`, `src/core/generated.test.ts:101-125`, `src/features/rulesync/rulesync-reconcile-global.test.ts:9-50`, `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/tests.md`
- **Deliverables**:
  - Add `"DSH_HOME"` and `"KIMCHI_CODING_AGENT_DIR"` to `TOOL_HOME_ENV_VARS` in `src/core/generated.ts`.
  - Add a shared exported helper in `src/core/generated.ts` (e.g. `configuredToolHomeEntries(env): readonly (readonly [name: (typeof TOOL_HOME_ENV_VARS)[number], dir: string])[]`) that iterates `TOOL_HOME_ENV_VARS`, skips blank values, and skips `KIMCHI_CODING_AGENT_DIR` whenever `env["KIMCHI_CODING_AGENT_DIR"] === env["KIMCHI_CODING_AGENT_DIR_DERIVED"]` (matching Rulesync's `getKimchiAgentDir()`).
  - Have `configuredToolHomes(env)` in `src/core/generated.ts` delegate to that helper (so `resolveGlobalOutputPaths` and `isProtectedUserRoot` / `pruneUserParents` in `src/core/generated-clean.ts` automatically honor the derived guard).
  - Update `isolatedGlobalEnv` in `src/features/rulesync/rulesync-reconcile-copies.ts` to reuse `configuredToolHomeEntries(sourceEnv)`, setting `env["KIMCHI_CODING_AGENT_DIR"] = ""` and `env["KIMCHI_CODING_AGENT_DIR_DERIVED"] = ""` by default before applying active overrides (so an active `KIMCHI_CODING_AGENT_DIR` override clears any colliding derived marker in the child process, and a derived/unset value never leaks an ambient host path).
  - Extend `src/core/generated.test.ts` to assert `DSH_HOME` and `KIMCHI_CODING_AGENT_DIR` are in `TOOL_HOME_ENV_VARS`, verify `resolveGlobalOutputPaths` + `isProtectedUserRoot` honor them when active, and verify `configuredToolHomes` / `resolveGlobalOutputPaths` ignore `KIMCHI_CODING_AGENT_DIR` when it equals `KIMCHI_CODING_AGENT_DIR_DERIVED`.
  - Extend `src/features/rulesync/rulesync-reconcile-global.test.ts` with a live Rulesync 56 test proving `generateGlobalBase` / `isolatedGlobalEnv` isolates an active `KIMCHI_CODING_AGENT_DIR` override back to the real tool-home path (without touching disk) and ignores a derived `KIMCHI_CODING_AGENT_DIR === KIMCHI_CODING_AGENT_DIR_DERIVED` (resolving under `.config/kimchi/harness/` in the real home).

### #3 Upgrade `voidzero-dev/setup-vp` to `v1.23.2` with `version-file: package.json` and refresh `actions.lock`
- **Scenarios**: `CI and release workflows resolve Vite+ from package.json via setup-vp@v1.23.2 with refreshed actions.lock`
- **Anchors**: `.github/workflows/ci.yml:31-36`, `.github/workflows/release.yml:56-61`, `.github/workflows/actions.lock:1-90`, `.rulesync/rules/project.md`
- **Deliverables**:
  - In `.github/workflows/ci.yml` and `.github/workflows/release.yml`, bump `voidzero-dev/setup-vp@v1.23.1` → `voidzero-dev/setup-vp@v1.23.2` and replace `version: "1.11.1"` with `version-file: package.json`.
  - Run `gh actions-lock` to update `.github/workflows/actions.lock` and verify `zizmor .github/workflows/` exits 0 with zero findings.

### #4 Re-verify Rulesync 56.0.0 & Vite+ 1.12 library rules, update project rule, and regenerate local context
- **Scenarios**: `Library rules and local context reflect verified Rulesync 56.0.0 and Vite+ 1.12.0 behavior`
- **Anchors**: `.rulesync/rules/lib-rulesync.md:7,39-89`, `.rulesync/rules/lib-vite-plus.md:7,11-28`, `.rulesync/rules/project.md:9`, `AGENTS.md`, `scripts/context-budget.ts:40-73`, `.rulesync/hooks.jsonc:1-13`, `.rulesync/rules/docs.md`
- **Deliverables**:
  - Re-verify `.rulesync/rules/lib-rulesync.md` pitfalls against installed `rulesync@56.0.0` in scratch folders (Arch 2B `gitignoreDestination: "gitexclude"` tracked `.gitignore` stripping, `NODE_ENV=test`, `antigravity-cli` nested rule flattening and `edit_file|write_file` hook matcher, `generate --strict`, and refused writes / symlink escapes exiting `1`), update `verified 2026-12-26 (rulesync 56.0.0)`, and update step 5 of the Upgrade checklist to mention `*_HOME` / `*_DIR` tool-home env vars cleanly.
  - Check `node_modules/vite-plus/` docs for `1.12.0` (per `lib-vite-plus.md`) and update `.rulesync/rules/lib-vite-plus.md` (`1.12, 2026-12-26`, updating the `1.11.1` note).
  - Update `.rulesync/rules/project.md` line 9 (`Vite+ 1.11` → `Vite+ 1.12`), keeping always-on lines at or below 150.
  - Run `npm run context` to regenerate `AGENTS.md` and `.agents/`, then verify `vp run context:budget && vp run markdownlint && vp run spellcheck`.

## Decision log
| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| Which outdated dependencies to upgrade? | Upgrade `rulesync` (`56.0.0`), `vite-plus` (`1.12.0`) + `setup-vp` (`v1.23.2`), `diff` (`10.0.1`), and `knip` (`6.58.0`); keep `@types/node` at `24.19.5` | Captures all latest tool/security/perf improvements while preserving the `engines.node >=24.15.0` API floor via `@types/node@24.x` | the developer, 2026-12-26; `research/upstream-releases.md` |
| How to support Rulesync v54–v56 tool-home env vars (`DSH_HOME`, `KIMCHI_CODING_AGENT_DIR`)? | Add both to `TOOL_HOME_ENV_VARS` with `KIMCHI_CODING_AGENT_DIR_DERIVED` guard (shared helper reused by `configuredToolHomes` and `isolatedGlobalEnv`) + unit and live global tests | Matches Rulesync's `getDshHome()` and `getKimchiAgentDir()` without duplicating derived-guard logic across core and features | the developer, 2026-12-26; `research/upstream-releases.md`; `research/code-map.md` |
| Integrate Rulesync v55 `generate --dry-run --diff` into `ownctx`? | No — keep current thin-orchestrator boundary | Avoids duplicating diff ownership and avoids Rulesync's documented MCP/shared-config secret exposure risk in logs | the developer, 2026-12-26; `.rulesync/rules/lib-rulesync.md` |
| How to configure `voidzero-dev/setup-vp` in `ci.yml` and `release.yml`? | Bump to `v1.23.2` and switch `version: "1.11.1"` to `version-file: package.json` | Single source of truth with `package.json` + lockfile (`setup-vp@v1.23.2` resolves exact locked version); refresh `actions.lock` via `gh actions-lock` | the developer, 2026-12-26; `research/upstream-releases.md` |
| Single PR vs two PRs (`[repository]` + `[package]`)? | Single PR (`feat/upgrade-rulesync-and-deps`) | One cohesive upgrade change triggering a minor release for user-facing `[package]` additions (`DSH_HOME`, `KIMCHI_CODING_AGENT_DIR`, `kimchi` completion metadata, `diff@10.0.1`) | the developer, 2026-12-26; `CONTRIBUTING.md` |
| Leave `.ownctx/record.json` (`"rulesync": "53.1.0"`) and test dummy semver literals untouched? | Yes | Provenance record and version-independence test coverage, consistent with archived `2026-12-22-feat-upgrade-tools-and-rulesync` | the lead · `changes/archive/2026-12-22-feat-upgrade-tools-and-rulesync/plan.md` |
| Add `specs/` delta sections? | No | Living specs under `specs/` already describe generic user-scope global output resolution, diffing, and additive target completion | the lead · `specs/init-and-modes/spec.md`, `specs/reconcile-and-upgrade/spec.md` |
