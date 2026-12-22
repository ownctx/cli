# upgrade-tools-and-rulesync — plan

Status: in progress 2026-12-22 · Lane: change
Base: `main` @ 7db56b4 · Branch: `feat/upgrade-tools-and-rulesync`
Models: stronger = Gemini Neon; faster = Gemini Helium · Approvals: commit, push, PR
Language: French

## Resume
- Read first: `spec.md`, then this file's tasks and decision log.
- Done: framing, grill research, spec, plan, Pass-1 & Pass-2 delta `oc-plan-reviewer` reviews (clean), Stage 2 confirmation (`commit, push, PR`), Tasks #1 (`30f717d`), #2 (`49e666d`), #3 (`6ac8e90`), and #4 (library rules re-verified, two-contract Rulesync philosophy codified, context regenerated via `npm run context`, `gate-changed` green: 7 passed).
- Next: Final whole-change review (§ 3) and `/oc-ship`.
- Step: Self-hosting fresh-session checkpoint — ready to resume in a fresh session for § 3 review and `/oc-ship`.

## Tasks
| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Upgrade npm devDependencies and regenerate Rulesync tables & schemas | done | `package.json`, `package-lock.json`, `src/core/harnesses.generated.ts`, `schemas/manifest.json`, `vite.config.ts` (if needed), `docs/reference.md` & `docs/templates/manifest.md` (if changed) | — | `vp run docs:check && vp check && vp run pack && npx vp test run --project core src/core/schemas/json-schema.test.ts src/engines/rulesync/ test/docs-schemas.test.ts && npx vp test run --project e2e test/e2e/package.test.ts` | stronger · medium |
| 2 | Make user-root pruning generic (remove per-tool list) and add `FREEHAND_HOME` | done | `src/core/generated.ts`, `src/core/generated-clean.ts`, `src/core/files.ts`, `src/features/uninstall/uninstall-project.ts`, `src/core/generated.test.ts`, `src/features/uninstall/uninstall-project.test.ts` | #1 | `npx vp test run --project core src/core/generated.test.ts src/features/uninstall/uninstall-project.test.ts` | faster · high |
| 3 | Sync CI workflow pins, release Actions, `actions.lock`, and `--strict` context budget | done | `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/actions.lock`, `scripts/context-budget.ts` | #1 | `node scripts/context-budget.ts && zizmor .github/workflows/` | faster · high |
| 4 | Re-verify library rules, codify two-contract Rulesync philosophy, and regenerate context | done | `.rulesync/rules/project.md`, `.rulesync/rules/lib-rulesync.md`, `.rulesync/rules/lib-vite-plus.md`, `CONTRIBUTING.md`, `AGENTS.md` | #1, #3 | `vp run context:budget && vp run markdownlint && vp run spellcheck` | faster · high |

### #1 Upgrade npm devDependencies and regenerate Rulesync tables & schemas
- **Scenarios**: `Outdated npm devDependencies upgraded while keeping @types/node on 24.x`, `Generated target table and manifest JSON Schema include the 4 new Rulesync 53.1.0 targets`
- **Anchors**: `package.json:61-91`, `scripts/rulesync-tables.ts:1-23`, `scripts/docs.ts:1-45`, `src/core/harnesses.generated.ts:1-93`, `src/core/schemas/json-schema.ts:1-20`, `src/core/schemas/json-schema.test.ts:1-45`, `vite.config.ts:10-46`, `test/e2e/package.test.ts:110-120`, `.rulesync/rules/lib-vite-plus.md`, `.rulesync/rules/lib-rulesync.md`
- **Deliverables**:
  - Update `devDependencies` in `package.json` and regenerate `package-lock.json` via `npm install`:
    `rulesync` `50.0.0`→`53.1.0`, `vite-plus` `1.10.0`→`1.11.1`, `typescript` `7.0.2`→`7.1.2`,
    `knip` `6.56.0`→`6.57.0`, `markdownlint-cli2` `0.24.2`→`0.25.0`, `rollup-plugin-license` `3.7.2`→`3.8.0`,
    `@angular-devkit/core` & `@angular-devkit/schematics` `22.3.1`→`22.3.2`, `liquidjs` `10.31.0`→`10.31.1`.
    Keep `@types/node` at `24.19.5` (enforces `engines.node >=24.15.0`).
  - Run `npm run docs:write` to regenerate `src/core/harnesses.generated.ts` (86 → 90 targets: `+freehand`, `+rovo`, `+traecn`, `+warpfactory`) and update `schemas/manifest.json` snapshot via `npx vp test run --project core src/core/schemas/json-schema.test.ts -u` (verify only the 4 new target IDs were added to `format.anyOf[0].enum`).
  - Verify `vp run docs:check`, `vp check` (TS 7.1.2 + Vite+ 1.11.1 static config extraction on `vite.config.ts` / `config/lint.ts` / `config/run.ts`), `vp run pack` (`onlyBundle` allowlist), `src/engines/rulesync/` tests (including `PLAN_VERSION = 4` and Valibot validation errors), and `test/e2e/package.test.ts` (`refusingNode` against `24.15.0`). Adjust `vite.config.ts` only if `vp pack` or static config extraction requires it.

### #2 Make user-root pruning generic (remove per-tool list) and add `FREEHAND_HOME`
- **Scenarios**: `User-scope resolution and isolation honor FREEHAND_HOME`, `User-scope empty-folder pruning protects $HOME and arbitrary direct child harness roots generically while pruning empty ~/.rulesync and leaving project-scope pruning untouched`
- **Anchors**: `src/core/generated.ts:13-21,53-76`, `src/core/generated-clean.ts:116-156`, `src/core/files.ts:54-76`, `src/features/uninstall/uninstall-project.ts:15-20,193-204`, `src/core/generated.test.ts:1-4,96-114,132-215`, `src/features/uninstall/uninstall-project.test.ts:370-404`, `.rulesync/rules/tests.md`
- **Deliverables**:
  - Add `"FREEHAND_HOME"` to `TOOL_HOME_ENV_VARS` in `src/core/generated.ts`, normalize `homedir()` via `resolve(homedir())` in `homeOf` (`src/core/generated.ts:53-57`) so trailing slashes in `$HOME` never break path equality checks, and make both JSDoc comments (`:13` and `:71`) count-agnostic.
  - Replace the hardcoded 9-harness directory list in `protectedUserRoots` (`src/core/generated-clean.ts`) with a generic predicate `isProtectedUserRoot(dir: string, env?: NodeJS.ProcessEnv): boolean` that protects normalized `$HOME`, every direct child directory of `$HOME` (`dirname(resolved) === home`), every configured tool-home dir (`configuredToolHomes(env)`), and `$XDG_CONFIG_HOME` when set; update `pruneUserParents` to use it.
  - Update `pruneFolders` in `src/core/files.ts` to take `isProtected?: (dir: string) => boolean` (replacing single-caller `protectedRoots?: ReadonlySet<string>`), and update its sole caller in `src/features/uninstall/uninstall-project.ts:201` to gate protection strictly to `scope === "user"` while excluding `resolve(root, ".rulesync")` so emptied `~/.rulesync` is still pruned (`scope === "user" ? { isProtected: (dir) => dir !== resolve(root, ".rulesync") && isProtectedUserRoot(dir) } : undefined`).
  - Extend `src/core/generated.test.ts` (count-agnostic top comment, `FREEHAND_HOME` in `TOOL_HOME_ENV_VARS`, trailing-slash `$HOME` handling, and `cleanDroppedGlobal` pruning empty nested subfolders while preserving arbitrary direct children of `$HOME` such as `~/.freehand`, `~/.rovo`, `~/.future-harness`) and extend `src/features/uninstall/uninstall-project.test.ts` to verify user-scope uninstall preserves arbitrary direct child harness roots (e.g. `~/.freehand`) while pruning emptied `~/.rulesync`, and project-scope uninstall does not leak user-scope root protection.

### #3 Sync CI workflow pins, release Actions, `actions.lock`, and `--strict` context budget
- **Scenarios**: `CI and release workflows pin Vite+ 1.11.1 and updated release Actions with refreshed actions.lock`, `Context budget check runs rulesync generate --strict for antigravity-cli`
- **Anchors**: `.github/workflows/ci.yml:31-36`, `.github/workflows/release.yml:27-39,55-61`, `.github/workflows/actions.lock:1-86`, `scripts/context-budget.ts:40-73`
- **Deliverables**:
  - Update `voidzero-dev/setup-vp` `version: "1.10.0"` → `"1.11.1"` in `.github/workflows/ci.yml` and `.github/workflows/release.yml`.
  - Bump `actions/create-github-app-token` `v3.4.0` → `v3.5.0` and `googleapis/release-please-action` `v5.0.3` → `v5.0.4` in `.github/workflows/release.yml`.
  - Run `gh actions-lock` to refresh `.github/workflows/actions.lock` and verify with `zizmor .github/workflows/`.
  - Add `"--strict"` to the `rulesync generate` invocation in `scripts/context-budget.ts` (`["generate", "--strict", "--targets", "antigravity-cli", "--output-roots", scratch]`) and verify `node scripts/context-budget.ts` exits 0.

### #4 Re-verify library rules, codify two-contract Rulesync philosophy, and regenerate context
- **Scenarios**: `Two-contract Rulesync philosophy and lightweight upgrade checklist live in one authoritative source with concise pointers`, `Library rules reflect verified Rulesync 53.1.0 and Vite+ 1.11 behavior`
- **Anchors**: `.rulesync/rules/project.md:1-69`, `.rulesync/rules/lib-rulesync.md:1-53`, `.rulesync/rules/lib-vite-plus.md:1-27`, `CONTRIBUTING.md:72-85`, `AGENTS.md`, `.rulesync/rules/docs.md`
- **Deliverables**:
  - Re-verify `.rulesync/rules/lib-rulesync.md` pitfalls against installed `rulesync@53.1.0` in a scratch folder (Arch 2B `gitignoreDestination: "gitexclude"` tracked `.gitignore` behavior, `NODE_ENV=test`, and v52.0.0 `antigravity-cli` nested rule flattening), update `verified 2026-12-22`, and make `.rulesync/rules/lib-rulesync.md` the single authoritative source for the **two-contract thin-orchestrator philosophy** (minimal wire-contract floor owned by `ownctx` vs template-owned domain compatibility via `manifest.rulesync`, zero version-gated feature branches, non-blocking completion tables) and its compact upgrade checklist.
  - Read `node_modules/vite-plus/AGENTS.md` (per `lib-vite-plus.md`), update `.rulesync/rules/lib-vite-plus.md` to `1.11, 2026-12-22` (noting any relevant `1.11.1` static config extraction caveat if encountered in `#1`).
  - Update `.rulesync/rules/project.md` (`Vite+ 1.10` → `Vite+ 1.11` and add one concise sentence under `## Practices` pointing to `.rulesync/rules/lib-rulesync.md`, keeping `context:budget` <= 150 lines) and update `CONTRIBUTING.md` § Glossary (`rulesync` bullet) with one concise sentence pointing to `.rulesync/rules/lib-rulesync.md` (no duplicated checklist or contract details).
  - Run `npm run context` to regenerate `AGENTS.md` and `.agents/`, then verify with the read-only checks (`vp run context:budget && vp run markdownlint && vp run spellcheck`).

## Decision log
| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| Keep `@types/node` on `24.19.5` instead of `26.6.12`? | Keep `24.19.5` | Enforces `engines.node >=24.15.0` API floor during type-checking; `24.19.5` is latest `24.x` | the lead · `.github/dependabot.yml:16-18`, `.github/workflows/ci.yml:22` |
| Regenerate `src/core/harnesses.generated.ts` and `schemas/manifest.json`? | Yes (`npm run docs:write` + schema snapshot update) | `rulesync@53.1.0` adds 4 targets (`freehand`, `rovo`, `traecn`, `warpfactory`, 86→90); `docs:check` and `json-schema.test.ts` require sync | the lead · `scripts/rulesync-tables.ts`, `src/core/schemas/json-schema.test.ts` |
| Include the 2 GitHub Actions bumps in `release.yml` + `gh actions-lock`? | Yes (`create-github-app-token@v3.5.0`, `release-please-action@v5.0.4`) | Completes upgrading all outdated repo tools in one clean change | the developer, 2026-12-22 |
| How should user-scope root protection and tool-home env vars adapt to Rulesync 52–53? | Option A1 + Pass-1 fix: replace hardcoded per-tool folder list with `isProtectedUserRoot` (normalizing `homeOf` via `resolve(homedir())`), gate in `uninstall-project.ts` to `scope === "user"` excluding `resolve(root, ".rulesync")`, and add `FREEHAND_HOME` to `TOOL_HOME_ENV_VARS` | Eliminates per-harness directory list maintenance permanently while preserving empty `~/.rulesync` cleanup, trailing-slash `$HOME` safety, and untouched project-scope pruning | the developer, 2026-12-22; Pass-1 `oc-plan-reviewer`; `research/rulesync-coupling-audit.md` |
| Adopt `rulesync generate --strict` in `[repository]` and/or `[package]`? | `[repository]` only (`scripts/context-budget.ts`); do NOT add `--harness`/`--strict` or `rulesync-capabilities.ts` in `[package]` | Thin-orchestrator philosophy: `ownctx` never reimplements or over-verifies Rulesync features; templates own compatibility with their declared `manifest.rulesync` range | the developer, 2026-12-22 |
| How to codify the Rulesync decoupling philosophy and handle `.ownctx/record.json` / test literals? | Option B + Pass-1 single-source fix: `.rulesync/rules/lib-rulesync.md` as single authoritative source for the two-contract model and compact upgrade checklist, with 1-sentence pointers in `.rulesync/rules/project.md` and `CONTRIBUTING.md`; keep `.ownctx/record.json` and test literals untouched | Aligns with RFC 9413 / Terraform / Copier / Tolerant Reader and `AGENTS.md` single-source-of-truth rule; `.ownctx/record.json` is provenance and varied test literals prove version independence | the developer, 2026-12-22; Pass-1 `oc-plan-reviewer`; `research/decoupling-philosophy.md` |
| Include unrelated audit refactors (`PROBE_FEATURES`, `plan.version !== 4` wording, `SHARED_FEATURES` dedup) in this change? | Option C1: Defer to dedicated stacked follow-up change(s) in a linked worktree based on `feat/upgrade-tools-and-rulesync` | YAGNI and scope discipline: keep this change clean and focused on the tool upgrade + generic root cleanup + philosophy codification | the developer, 2026-12-22; `research/rulesync-coupling-audit.md` |
| Adopt `preserveUnownedSkills: string[]` or programmatic `watch()`? | No code change | `rulesync-config.ts` already preserves user-set `preserveUnownedSkills` via `...rest`; `ownctx` keeps zero runtime deps and invokes Rulesync via CLI only | the lead · `src/engines/rulesync/rulesync-config.ts:121`, `research/rulesync-50-to-53.md` |
| Add `rovo`, `traecn`, `warpfactory` to `cspell.json` during Task #1? | Yes | `npm run docs:write` added the 4 new Rulesync 53.1.0 targets to `docs/templates/manifest.md`; `spellcheck` requires non-English target IDs in `cspell.json` | the lead · `gate-changed` (`spellcheck` FAIL) |
