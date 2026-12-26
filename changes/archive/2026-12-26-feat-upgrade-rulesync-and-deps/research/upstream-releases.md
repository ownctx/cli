# Upstream release research — upgrade-rulesync-and-deps

Verified directly via GitHub Releases API and upstream source files on 2026-12-26.

## 1. `rulesync`: `53.1.0` → `56.0.0` (`dyoshikawa/rulesync`)

- **v54.0.0** (`2026-12-24`):
  - New tool-home env var: `DSH_HOME` applies to every `dsh` feature (`src/utils/dsh.ts`, `src/e2e/e2e-dsh-home.spec.ts`, `#4445`).
  - Breaking: refused writes now make `generate` and `convert` exit with code `1` (`#4434`).
  - Breaking: `--strict` no longer treats default features/targets as explicitly named, while misspelled targets/features and targets without an output root now fail (`#4427`).
  - Domain target features/fixes (owned by templates/Rulesync): `dsh` hooks, Kiro sessionTypes/sandbox, Codex CLI permissions, OpenCode/Kilo/MiMo Code hook commands & permissions, Rovo regex bash patterns.
- **v55.0.0** (`2026-12-25`):
  - Feature: `rulesync generate --check --diff` / `--dry-run --diff` (also `--json` `data.diffs` / `error.details.diffs`, `#4425`, `#4481`). Docs explicitly warn `--diff` can expose MCP tokens and shared config secrets in logs.
  - Breaking: symlink pointing outside output root now causes `generate`, `--check`, and `convert` to exit `1` (`#4483`).
  - Breaking: `import --global` now writes every source to `~/.rulesync/` and adds `data.destination` in `--json` (`#4459`). (`ownctx` only invokes project-mode `import` in a temp dir.)
  - Fixes: hook comma-list matchers (`Edit, Write`) and exact-name rules across Antigravity, OpenCode-family, Pi, etc. (`#4453`, `#4464`, `#4475`, `#4487`); `--delete` no longer reports never-generated files (`#4456`).
- **v56.0.0** (`2026-12-25`):
  - New target: `kimchi` (`#4523`, `src/constants/kimchi-paths.ts`, `src/utils/kimchi.ts`).
  - New tool-home env var: `KIMCHI_CODING_AGENT_DIR` (`src/utils/kimchi.ts`, `src/e2e/e2e-kimchi-agent-dir.spec.ts`). Crucial rule from `getKimchiAgentDir()`: `if (!configured?.trim() || configured === process.env[KIMCHI_AGENT_DIR_DERIVED_ENV]) return undefined;` — when `KIMCHI_CODING_AGENT_DIR === KIMCHI_CODING_AGENT_DIR_DERIVED` (set by Kimchi on child processes), it is **not** an override and default `~/.config/kimchi/harness` applies.
  - Complete documented tool-home list in `docs/reference/cli-commands.md` (v56.0.0 § Tool home overrides): `HERMES_HOME`, `KIMI_CODE_HOME`, `KIMCHI_CODING_AGENT_DIR`, `DEEPAGENTS_HOME`, `DSH_HOME`, `FREEHAND_HOME`, `PI_CODING_AGENT_DIR` (+ home-relative `PI_CONFIG_DIR` / `OMP_PROFILE` / `PI_PROFILE` for `oh-my-pi`, already isolated by `HOME`), `KIRO_HOME`, `CLAUDE_CONFIG_DIR`.
  - Breaking: `codexcli` commands move from `~/.codex/prompts/` to `.agents/skills/` (`~/.agents/skills/` with `--global`) (`#4522`).
  - Fix: `generate --retire-targets` also removes command skill directories when `--features commands,skills` is passed (`#4520`).
  - Deprecation notice: `tabnine` target scheduled for removal in a major release after 2026-12-31 (`#4519`).
  - Plan schema: `generate --json` plan remains `version: 4` (`src/e2e/e2e-generate-plan.spec.ts`).

## 2. `vite-plus`: `1.11.1` → `1.12.0` (`voidzero-dev/vite-plus`)

- Released `2026-12-24`.
- **Security**: ignores `NPM_CONFIG_REGISTRY` when downloading package managers ([GHSA-wjh6-3hx9-jchm](https://github.com/voidzero-dev/vite-plus/security/advisories/GHSA-wjh6-3hx9-jchm), high); upgrades Rust signature-verification crates `curve25519-dalek` 5.1.0 (`RUSTSEC-2026-0620`) and `crypto-bigint` 0.7.12 (`RUSTSEC-2026-0387`).
- **Performance**: `vp run` reads each shared input file once per run across cached tasks (`vite-task#1203`, `#1209`); `vp check` loads `vite.config.*` once when config reuses shared objects/arrays (`#3951`).
- **Bundled tools**: `vite` `8.4.4`→`8.4.5`, `tsdown` `0.23.10`→`0.23.11`, `oxc-node` `1.0.4`→`1.1.0`, `oxlint` `1.98.0`→`1.99.0`, `oxfmt` `0.83.0`→`0.84.0`, `tsrs` `7.1.0-rc.5`→`7.1.0` (first stable 7.1, based on TS 7.1.2).
- **Lint**: new default error rule `vite-plus/vitest-matcher-types` when `vite.config.*` has a `lint` block (`#3956`).
- **Pack**: `UserConfig["pack"]` now also accepts a function (`#4009`; `vite.config.ts` does not derive that type).

## 3. `voidzero-dev/setup-vp`: `v1.23.1` → `v1.23.2`

- Verified in `README.md` (`v1.23.2`, lines 146–156): `version-file: package.json` resolves the Vite+ version from the lockfile when it satisfies `package.json`'s spec (`#246`, `#247`).
- Also verifies cached/downloaded `sfw` binaries against pinned SHA-256 digests (`#243`) and rejects unknown `run-install` keys (`#240`).
- All other GitHub Actions in `.github/workflows/` and `zizmor 1.33.1` are already at their latest releases.

## 4. `diff` (`jsdiff`): `9.0.0` → `10.0.1` (`kpdecker/jsdiff`)

- `10.0.1` republishes `10.0.0` without the accidental `.yarn` folder.
- **Performance & bundle**: ~4× faster Myers diff loop (`#712`), unique-token pruning (`#744`), Babel runtime removed (`#722`), DoS/ReDoS hardening in patch functions, options no longer mutated (`#756`).
- **Breaking changes checked against `src/core/diff.ts` (`createTwoFilesPatch` with `FILE_HEADERS_ONLY`)**: filenames with leading/trailing spaces are now quoted in patch headers (`#749`); `Index:` quoting (`#705`, unused under `FILE_HEADERS_ONLY`); `diffJson`/`diffWords`/`applyPatch` changes (unused by `ownctx`).

## 5. `knip`: `6.57.0` → `6.58.0` (`webpro-nl/knip`)

- Released `2026-12-23`.
- Adds parsing for `vp build/dev/fmt/lint/preview/test` script options (`#2688`), CSpell `--config`/`-c` (`#2658`), `process.execPath` in child calls (`#2679`), cycle detection & `cycles.allow` hints, and strict-mode type-only import checks.

## 6. `@types/node` & `ownctx/templates`

- `@types/node@24.19.5` is the latest `24.x` release (`26.6.12` is `26.x`); stays pinned to `24.19.5` to hold the `engines.node >=24.15.0` API floor.
- `ownctx/templates` `main` HEAD is `472eaf6b13621172c1d6466fa122c57a216848db`, matching `.ownctx/record.json`.
