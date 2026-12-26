# Code map — upgrade-rulesync-and-deps

Mapped on `main` @ `e9bf145` (2026-12-26).

## Entry points & blast radius

### 1. Dependencies, bundle, and generated tables/schemas
- `package.json:63-91` — `devDependencies` (28 packages, exact pins). Outdated packages to bump: `diff` (`9.0.0` → `10.0.1`), `knip` (`6.57.0` → `6.58.0`), `rulesync` (`53.1.0` → `56.0.0`), `vite-plus` (`1.11.1` → `1.12.0`). `@types/node` (`24.19.5`) stays on latest `24.x` to hold `engines.node >=24.15.0`.
- `vite.config.ts:10-46` — `bundled` allowlist includes `"diff"`; `vp pack` emits `dist/THIRD-PARTY-LICENSES.md` via `rollup-plugin-license`.
- `config/lint.ts:108-252` — Oxlint config (`vite-plus/lint`). `vite-plus@1.12.0` adds default rule `vite-plus/vitest-matcher-types` when a `lint` block is present.
- `config/run.ts:68-103` — Vite Task definitions (`check`, `knip`, `spellcheck`, `markdownlint`, `docs:check`, `context:budget`, `test:core`, `test:commands`, `test:e2e`, `pack`, `test`).
- `scripts/rulesync-tables.ts:1-23` + `scripts/docs.ts:1-45` — generates `src/core/harnesses.generated.ts` (`RULESYNC_TARGETS`), `docs/reference.md`, and `docs/templates/manifest.md` from installed `rulesync` (`ALL_TOOL_TARGETS`). Run `npm run docs:write` twice when new targets are added so `docs/templates/manifest.md` picks up the updated `RULESYNC_TARGETS`.
- `src/core/harnesses.ts:3-15` — derives `KNOWN_FORMATS` from `RULESYNC_TARGETS`.
- `src/core/schemas/json-schema.test.ts:1-24` — snapshot-tests `schemas/manifest.json` (update with `-u` after `docs:write` so `format.anyOf[0].enum` includes `"kimchi"`).
- `cspell.json:27-162` — word list for `spellcheck` (add `"kimchi"` if flagged in `docs/templates/manifest.md` or rules).
- `src/core/diff.ts:4,20-31` — sole caller of `diff` (`createTwoFilesPatch`, `FILE_HEADERS_ONLY`). Covered by `src/core/diff.test.ts:1-57`.
- `test/e2e/package.test.ts:100-120` — verifies `dist/THIRD-PARTY-LICENSES.md`, zero external imports, and `refusingNode(repository, [...bundledFolders(), "node_modules/rulesync"], NODE_FLOOR)`.

### 2. User-scope tool-home environment variables (`DSH_HOME`, `KIMCHI_CODING_AGENT_DIR`)
- `src/core/generated.ts:12-21` — `TOOL_HOME_ENV_VARS` (currently 7 vars: `CLAUDE_CONFIG_DIR`, `KIRO_HOME`, `HERMES_HOME`, `KIMI_CODE_HOME`, `DEEPAGENTS_HOME`, `PI_CODING_AGENT_DIR`, `FREEHAND_HOME`). Missing `DSH_HOME` (Rulesync v54.0.0) and `KIMCHI_CODING_AGENT_DIR` (Rulesync v56.0.0).
- `src/core/generated.ts:59-67` — `configuredToolHomes(env)`: iterates `TOOL_HOME_ENV_VARS` and returns deduplicated resolved paths. Used by `resolveGlobalOutputPaths` (`:73-93`) and `isProtectedUserRoot` / `pruneUserParents` (`src/core/generated-clean.ts:126,137`).
- `src/features/rulesync/rulesync-reconcile-copies.ts:35-67` — `isolatedGlobalEnv(tmp, sourceEnv)`: iterates `TOOL_HOME_ENV_VARS` to create fake tool-home dirs and map them in `toolDirMap`. Duplicating the active-var check here would diverge on `KIMCHI_CODING_AGENT_DIR_DERIVED`; extracting a small helper in `src/core/generated.ts` (e.g. `configuredToolHomeEntries(env)`) keeps the derived-marker check in one place.
- `src/core/process.ts:10` — child-process `env` merges over `process.env`; setting inactive `KIMCHI_CODING_AGENT_DIR` and `KIMCHI_CODING_AGENT_DIR_DERIVED` to `""` in `isolatedGlobalEnv` prevents host `process.env` leaks and clears any derived marker when isolating an active override.
- `src/core/generated.test.ts:101-125` — unit tests covering `TOOL_HOME_ENV_VARS` and `resolveGlobalOutputPaths`.
- `src/features/rulesync/rulesync-reconcile-global.test.ts:9-50` — live Rulesync test for `generateGlobalBase` + `isolatedGlobalEnv`.

### 3. Rulesync CLI wire-contract touchpoints
- `src/engines/rulesync/rulesync-run.ts:144-169` — `runRulesync`: fails visibly with `RulesyncError("RULESYNC_FAILED", ...)` on any non-zero exit (compatible with Rulesync v54 `#4434` / v55 `#4483` exiting 1 on refused writes and symlink escapes).
- `src/engines/rulesync/rulesync-paths.ts:75-133` — `planWrites`: validates Rulesync `generate --json` plan v4 (`version: 4`, `operations[].action` in `["write", "delete"]`). Unchanged in Rulesync v56.0.0.
- `src/engines/rulesync/rulesync-start.ts:103-169` — `startImport`: invokes project-mode `rulesync import --targets <t> --features <f> --json` in a temp dir and reads `success` + `warnings` (unaffected by v55 `import --global` `~/.rulesync/` change).
- `src/features/rulesync/rulesync-plan.ts:71-84` — `retirement`: invokes `rulesync generate --retire-targets <targets> --features <features>`, automatically gaining v56 `#4520` command-skill cleanup.
- `scripts/context-budget.ts:40-73` — invokes `rulesync generate --strict --targets antigravity-cli --output-roots <scratch>` and `rulesync doctor --strict` (exercise v54 `#4427` `--strict` semantics).

### 4. CI workflows & library rules
- `.github/workflows/ci.yml:31-36` — `voidzero-dev/setup-vp@v1.23.1` with hardcoded `version: "1.11.1"`.
- `.github/workflows/release.yml:56-61` — `voidzero-dev/setup-vp@v1.23.1` with hardcoded `version: "1.11.1"`.
- `.github/workflows/actions.lock` — commit-SHA lockfile checked by `zizmor`; regenerate via `gh actions-lock` after any `uses:` edit.
- `.rulesync/rules/lib-rulesync.md:7,10-89` — authoritative two-contract rule, upgrade checklist, and verified pitfalls (`verified 2026-12-22 (rulesync 53.1.0)`).
- `.rulesync/rules/lib-vite-plus.md:7,11-28` — Vite+ guidance (`1.11, 2026-12-22`).
- `.rulesync/rules/project.md:9` — stack summary (`Vite+ 1.11`); renders into `AGENTS.md` via `npm run context`.
- `.rulesync/hooks.jsonc:1-13` → `.agents/hooks.json:1-15` — Antigravity `postToolUse` hook (`matcher: "edit_file|write_file"`).
- `.ownctx/record.json:3` — `"rulesync": "53.1.0"` (kept untouched as install provenance, matching archived `2026-12-22-feat-upgrade-tools-and-rulesync`).

## Precedent in archive
- `changes/archive/2026-12-22-feat-upgrade-tools-and-rulesync/` — prior Rulesync (`50.0.0` → `53.1.0`) + Vite+ (`1.10.0` → `1.11.1`) + tool-home (`FREEHAND_HOME`) upgrade: established the two-contract boundary, non-goal of leaving `.ownctx/record.json` and unit-test semver literals untouched, and no `specs/` delta when living specs already match generically.
