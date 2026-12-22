# Non-RuleSync CLI tools & GitHub Actions — research

Verified 2026-12-22 via `npm outdated`, `npm view <pkg>@<latest> engines`, GitHub Releases API (`gh api repos/<owner>/<repo>/releases/latest`), and release notes summaries.

## 1. npm `devDependencies` (`package.json`)

Every candidate upgrade below satisfies `engines.node: ">=24.15.0"` (verified via `npm view <pkg>@<latest> engines`).

| Package | Current | Latest | Node `engines` | Bundled in `dist/`? | Notes & risks |
| --- | --- | --- | --- | --- | --- |
| `vite-plus` | `1.10.0` | `1.11.1` | `^22.18.0 \|\| ^24.11.0 \|\| >=26.0.0` | No (dev tool) | Security fixes (4 high-severity + 5 advisories); static config extraction in `vp check`/`vp fmt`/`vp lint` (verify `vite.config.ts` imports `./config/lint.ts` & `./config/run.ts` work cleanly, else `skipStaticExtraction: true`); `vp run --no-bail`/`--if-present`. **Sync CI pin** in `.github/workflows/ci.yml:33` and `.github/workflows/release.yml:58` (`setup-vp` `version: "1.11.1"`), plus `.rulesync/rules/project.md` and `.rulesync/rules/lib-vite-plus.md`. |
| `typescript` | `7.0.2` | `7.1.2` | `>=16.20.0` | No (dev tool) | Modular programmatic API, `--target es2026`, `contentMappers`, narrower distributive conditional / equality narrowing checks (verify `vp check`). |
| `knip` | `6.56.0` | `6.57.0` | `^20.19.0 \|\| >=22.12.0` | No (dev tool) | Cloudflare plugin, Rslib config discovery, Astro/workspace refinements. No breaking changes reported. |
| `markdownlint-cli2` | `0.24.2` | `0.25.0` | `>=22` | No (dev tool) | `--format` CLI flag, formatter warning severities, underlying `markdownlint` engine bump (verify `markdownlint` gate step). |
| `rollup-plugin-license` | `3.7.2` | `3.8.0` | `>=14.0.0` | No (build plugin) | Lazy build plugin emitting `dist/THIRD-PARTY-LICENSES.md` (`vite.config.ts`); verify `vp run pack` output. |
| `@angular-devkit/core` | `22.3.1` | `22.3.2` | `^22.22.3 \|\| ^24.15.0 \|\| >=26.0.0` | **Yes** (`onlyBundle`) | Patch release; verify `vp pack` (`onlyBundle` allowlist) and `refusingNode()` e2e test. |
| `@angular-devkit/schematics` | `22.3.1` | `22.3.2` | `^22.22.3 \|\| ^24.15.0 \|\| >=26.0.0` | **Yes** (`onlyBundle`) | Patch release; verify `vp pack` and schematic rendering tests. |
| `liquidjs` | `10.31.0` | `10.31.1` | `>=16` | **Yes** (`onlyBundle`) | Ruby Liquid alignment fixes (`uniq`/`compact`, `where_exp`/`reject_exp`/`find_exp` truthiness, `round`, unsafe integer range bounds, Unicode). Verify template rendering tests and update `.rulesync/rules/lib-liquidjs.md` verified date if needed. |
| `@types/node` | `24.19.5` | `26.6.12` (latest `24.x`: `24.19.5`) | — | No | **Must stay on `24.19.5`** per `.github/dependabot.yml:16-18` and `.github/workflows/ci.yml:22` to enforce the `engines.node: ">=24.15.0"` API floor. |

## 2. GitHub Actions & CI tools (`.github/workflows/`)

Checked via `gh api repos/<repo>/releases/latest` (2026-12-22):
- **Upgrades available**:
  - `actions/create-github-app-token`: `v3.4.0` → `v3.5.0` (`.github/workflows/release.yml:28`)
  - `googleapis/release-please-action`: `v5.0.3` → `v5.0.4` (`.github/workflows/release.yml:35`)
  - `voidzero-dev/setup-vp` `version:` input: `"1.10.0"` → `"1.11.1"` (`.github/workflows/ci.yml:33`, `.github/workflows/release.yml:58`)
- **Already latest**:
  - `actions/checkout@v7.0.1`
  - `actions/cache@v6.1.0`
  - `actions/setup-node@v7.2.0`
  - `actions/upload-artifact@v7.0.2`
  - `actions/download-artifact@v8.0.2`
  - `amannn/action-semantic-pull-request@v6.1.4`
  - `github/gh-actions-lock@verify/v0.5.1`
  - `voidzero-dev/setup-vp@v1.23.1`
  - `zizmorcore/zizmor-action@v0.9.2`
  - `zizmor` binary `1.33.1`
- **Lockfile coupling**: Any `uses:` edit in `.github/workflows/*.yml` requires re-running `gh actions-lock` to regenerate `.github/workflows/actions.lock` (checked by CI `zizmor` job).
