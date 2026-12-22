# RuleSync 50.0.0 → 53.1.0 — research

Verified 2026-12-22 against official `dyoshikawa/rulesync` GitHub releases (`v51.0.0`, `v52.0.0`, `v53.0.0`, `v53.1.0`), `npm view rulesync@53.1.0`, and direct inspection of the unpacked `rulesync@53.1.0` package (`dist/index.d.ts`, `dist/*.js`, `README.md`, `package.json`) compared against installed `node_modules/rulesync` (`50.0.0`).

## Verified direct diff (`50.0.0` → `53.1.0`)
- **`engines.node`**: `>=22.22.0` → `^22.22.2 || ^24.15.0 || >=26.0.0` (PR #4330). Compatible with `ownctx/cli`'s `>=24.15.0`.
- **Runtime dependencies**: shrunk from 156 packages (~62 MB) to 10 packages (~5.5 MB), replacing `zod` with `valibot` (`v53.1.0`, PR #4418) and replacing `es-toolkit`, `@modelcontextprotocol/sdk`, `@toon-format/toon`, `minisearch`, Octokit, `@inquirer/checkbox`, and `globby` with internal implementations (`v53.0.0`, PR #4404–#4410).
- **Programmatic exports**: zero removed exports; added `watch`, `WatchOptions`, `WatchHandle`, `WatchErrorEvent` (`v51.0.0`, PR #4327, #4331).
- **`ALL_FEATURES`**: unchanged (`rules`, `ignore`, `mcp`, `models`, `subagents`, `commands`, `skills`, `hooks`, `permissions`, `checks`, `workflows`).
- **`ALL_TOOL_TARGETS`**: 86 → **90** targets; zero removed; **+4 added**:
  1. `freehand` (`v52.0.0`, PR #4368 — Microsoft Freehand; global rules `~/.freehand/AGENTS.md`, project/global commands `.freehand/commands/`, global skills `~/.freehand/skills/`, global MCP/hooks `~/.freehand/config.json`; honors **`FREEHAND_HOME`**).
  2. `warpfactory` (`v52.0.0`, PR #4366 — Warp Factories `v1alpha1`; opt-in via `OPT_IN_TARGETS`, excluded from `*`; `factory/workers/`, `factory/skills/`, `factory/factory.yaml`).
  3. `rovo` (`v53.0.0` + `v53.1.0`, PR #4384, #4387, #4388, #4391 — Atlassian Rovo CLI, global-only; `~/.rovo/AGENTS.md`, `~/.rovo/mcp.json`, `~/.rovo/config.yml` including `toolPermissions`, `~/.rovo/skills/`, `~/.rovo/subagents/`, `~/.rovo/prompts/` + `prompts.yml`).
  4. `traecn` (`v53.0.0`, PR #4186 — Trae CN; project rules `.trae/rules/`, user rules `~/.trae-cn/user_rules/`).
  *(Note: PR #4186 release-note search mentioned `workbuddy`/`workbuddy-ai`, but direct verification of `rulesync@53.1.0/dist` confirms neither string exists in `53.1.0` — only the 4 targets above are in `ALL_TOOL_TARGETS`.)*
- **`PLAN_VERSION` (`generate --json` / `--dry-run --json`)**: still `PLAN_VERSION = 4` (verified in `dist/`). `src/engines/rulesync/rulesync-paths.ts` remains compatible.
- **`NODE_ENV=test` (`isEnvTest`)**: still `process.env.NODE_ENV === "test"` in `dist/` (`.rulesync/rules/lib-rulesync.md` and `test/helpers/test-setup.ts` remain valid).
- **`SHARED_USER_MANAGED_CONFIG_PATHS`**: added `.rovo/config.yml`, `.rovo/mcp.json`, `factory/factory.yaml`.
- **Tool-home env vars**: added **`FREEHAND_HOME`** (`v52.0.0`) alongside existing `CLAUDE_CONFIG_DIR`, `KIRO_HOME`, `HERMES_HOME`, `KIMI_CODE_HOME`, `DEEPAGENTS_HOME`, `PI_CODING_AGENT_DIR` (note: `rulesync` docs also mention `PI_CONFIG_DIR` / `OMP_PROFILE` / `PI_PROFILE` for oh-my-pi).
- **`ConfigParamsSchema` keys**: zero added or removed top-level keys; `preserveUnownedSkills` widened from `boolean` to `boolean | string[]` (`v51.0.0`, PR #4334).

## Per-version notable & breaking changes

### v51.0.0 (2026-12-19) — https://github.com/dyoshikawa/rulesync/releases/tag/v51.0.0
- `engines.node` narrowed to `^22.22.2 || ^24.15.0 || >=26.0.0` (PR #4330).
- New programmatic `watch(options)` API with debouncing, non-overlapping runs, `AbortSignal`, `onError` (PR #4327, #4331).
- `preserveUnownedSkills` accepts `boolean | string[]` (exact skill names kept during `generate --delete`) (PR #4334).
- Amp permissions unwraps `stdbuf`, `setsid`, `ionice`; Cursor non-string flow-list globs imported as text; Crush/Command Code/Kiro non-YAML leading `---` kept as body with warning (PR #4336).

### v52.0.0 (2026-12-19) — https://github.com/dyoshikawa/rulesync/releases/tag/v52.0.0
- **Breaking — Antigravity CLI project rules flattened**: non-root rules in subfolders of `.rulesync/rules/` are now written to `.agents/rules/<kebab-case>.md` (matching `antigravity-ide`). Nested files in `.agents/rules/` warn once on import/convert/doctor (PR #4376). *(This repo's `.rulesync/rules/` has no subfolders, and `probeTargetPaths` uses flat rule files.)*
- **Breaking — Amp/Claude Code deduplication**: when both run at project root, non-root rules written to `.claude/rules/` are omitted from Amp's `.agents/memories/` and `AGENTS.md` TOON block (PR #4379).
- **Breaking — OpenCode provider merge**: preserves hand-written provider/model keys instead of replacing whole provider blocks (PR #4377).
- **Breaking — `--retire-targets` with `preserveUnownedSkills: true`**: matches source skill names strictly (case and Unicode normalization) (PR #4380).
- New targets: `warpfactory` (PR #4366), `freehand` with `FREEHAND_HOME` (PR #4368).
- Per-target updates: `grokbuild` prompt hooks, `fx` global permissions, `qwencode` per-hook `enabled`/`disabled`, `kimi-code` MCP/skills config, `qoder` `QueryEnd` hook, `opencode` custom provider model discovery, `crush` `failClosed`, `vibe` v3.2.4–3.2.7, `antigravity-plugin` 1.1.0 portable hooks note.

### v53.0.0 (2026-12-22) — https://github.com/dyoshikawa/rulesync/releases/tag/v53.0.0
- **Breaking — Permissions & hooks**: OpenCode/MiMo/Kilo no longer let later looser rules override `deny`/`ask` (PR #4393); order-sensitive permission files are rewritten instead of reported "up to date" (PR #4399); `import`/`convert` refuse non-boolean `failClosed` and skip model providers with credentials in URL (PR #4394); project-scope `import`/`convert` do not follow symlinks escaping the project (PR #4397).
- **Breaking — Install/lockfile & MCP**: `rulesync install` verifies commit reachability and npm ref (PR #4396); `rulesync mcp` writes only protocol messages to stdout (startup line moved to stderr) (PR #4405); Muse Code `.settings.json.lock` (PR #4026).
- New targets: `rovo` (global-only, PR #4384, #4387, #4391), `traecn` (PR #4186).
- Packaging diet: 156 → 10 production deps (PR #4404–#4410).

### v53.1.0 (2026-12-22) — https://github.com/dyoshikawa/rulesync/releases/tag/v53.1.0
- **New feature — `generate --strict`**: writes everything supported targets can render, then exits `1` naming every explicitly named target that skipped an explicitly named feature (`error.details.skippedTargets` under `--json`). Wildcard targets/features (`*`) warn but do not fail (PR #4416).
- **New feature — `rovo` permissions**: `generate --global --targets rovo --features permissions` merges `toolPermissions` into `~/.rovo/config.yml` (PR #4388).
- **Breaking — Validation error text (Zod → Valibot)**: error messages changed from Zod JSON arrays to one-line Valibot messages; accepted inputs, exit codes, and generated outputs unchanged (PR #4418).

## CLI adaptation analysis & grill decision candidates (OPTIONAL / NOT a requirement)
1. **Required by upgrade**:
   - Bump `devDependencies.rulesync` to `"53.1.0"` and regenerate `src/core/harnesses.generated.ts` via `npm run docs:write` (adds `freehand`, `rovo`, `traecn`, `warpfactory`; 86 → 90 targets).
   - Re-verify `lib-rulesync.md` pitfalls against `53.1.0` (including Arch 2B `gitignoreDestination: "gitexclude"`, `doctor --strict`, `antigravity-cli` rule flattening) and update `.rulesync/rules/lib-rulesync.md` verified date & notes.
   - Update `.ownctx/record.json` `"rulesync"` pin? (Verify whether repo's own record should bump `"50.0.0"` → `"53.1.0"`.)
2. **Recommended adaptation — Global tool-home env var (`FREEHAND_HOME`) and protected user roots**:
   - `src/core/generated.ts` (`TOOL_HOME_ENV_VARS`) currently tracks 6 tool-home env vars (`CLAUDE_CONFIG_DIR`, `KIRO_HOME`, `HERMES_HOME`, `KIMI_CODE_HOME`, `DEEPAGENTS_HOME`, `PI_CODING_AGENT_DIR`). Adding `FREEHAND_HOME` (and optionally `PI_CONFIG_DIR` if applicable) keeps global isolation (`isolatedGlobalEnv`), path resolution (`resolveGlobalOutputPaths`), and empty-folder protection (`protectedUserRoots`) accurate for `freehand`. Also optionally add `.freehand` and `.rovo` to `protectedUserRoots` in `src/core/generated-clean.ts`.
3. **Optional adoption — `generate --strict` (`v53.1.0`)**:
   - In **[repository]** (`scripts/context-budget.ts`): adding `--strict` to `rulesync generate --targets antigravity-cli` catches silent feature skips if `antigravity-cli` ever drops support for a feature listed in `rulesync.jsonc` (need to verify `antigravity-cli` supports all 5 features in `rulesync.jsonc` in project scope first).
   - In **[package]** (`ownctx`): MUST NOT be enabled by default in `ownctx` because `rulesync.jsonc` lists 4+ features (`rules`, `skills`, `subagents`, `commands`, ...) and many targets only support a subset; could only be an opt-in flag if desired (recommend deferring / YAGNI).
4. **Already compatible / no code change needed**:
   - `preserveUnownedSkills: string[]` (`v51.0.0`): `rulesync-config.ts` spreads `...rest` so any user-configured `string[]` is preserved verbatim; `rulesync-uninstall.ts` already lists `"preserveUnownedSkills"` in `OWNCTX_CONFIG_KEYS`.
   - `watch(options)` (`v51.0.0`): programmatic API only; `ownctx` keeps zero runtime deps and invokes `rulesync` via CLI.
   - `SHARED_USER_MANAGED_CONFIG_PATHS` additions (`.rovo/mcp.json`, `.rovo/config.yml`, `factory/factory.yaml`): `rulesync-shared.ts` infers JSON/JSONC shapes dynamically and `generated-clean.ts` already guards YAML configs via `CONFIG_EXT`.
   - `OPT_IN_TARGETS` (`warpfactory`): `ownctx` always names explicit targets, never `["*"]`.
