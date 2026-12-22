# Code map — `ci-pr-partial-task-cache`

Target: **[repository]** (GitHub Actions CI workflow, gate runner script, and gate unit tests).

## Area and incumbent

- `.github/workflows/ci.yml:10-12` — `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: ${{ github.event_name == 'pull_request' }} }`.
- `.github/workflows/ci.yml:14-70` — `test` job (`ubuntu-latest`, `permissions: { contents: read }`, Node `["26"]` on `pull_request` and `["24.15.0", "26"]` on `push`/`workflow_dispatch`):
  - `ci.yml:46-52` — `Restore Vite Task cache` (`id: vite-task-cache`, `actions/cache/restore@v6.1.0`):
    - `path: node_modules/.vite/task-cache`
    - `key: vite-task-v1-${{ runner.os }}-${{ runner.arch }}-node-${{ matrix.node }}-${{ github.run_id }}-${{ github.run_attempt }}`
    - `restore-keys: vite-task-v1-${{ runner.os }}-${{ runner.arch }}-node-${{ matrix.node }}-`
  - `ci.yml:54` — `vp run context` (an npm script in `package.json:53`, NOT a `run.tasks` task, so uncached by Vite Task).
  - `ci.yml:56` — `npm run gate` (currently has no `id:`).
  - `ci.yml:57-62` — `Save Vite Task cache` (`actions/cache/save@v6.1.0`), currently `if: success()`, `key: ${{ steps.vite-task-cache.outputs.cache-primary-key }}`.
  - `ci.yml:64-70` — `actions/upload-artifact@v7.0.2` (`if: failure()`, uploads `.tmp/gate/`).
- `.github/workflows/ci.yml:76-92` — `zizmor` job runs `github/gh-actions-lock@verify/v0.5.1` and `zizmorcore/zizmor-action@v0.9.2` (`version: 1.33.1`, `persona: regular`). Locally runnable via `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/`.
- `.github/workflows/release.yml:54-61` — `build` job sets `cache: false` on `voidzero-dev/setup-vp@v1.23.1` and never restores or saves `node_modules/.vite/task-cache`.
- `scripts/gate.ts:117-141` — loops over selected `steps`, tracks `count = { passed, replayed, failed, skipped }` (`replayed <= passed` always holds because `replayed` increments only inside `if (result.code === 0)`), prints `::group::<step> log` when `process.env["GITHUB_ACTIONS"] === "true"` (`scripts/gate.ts:133-135`), prints `gate: <passed> passed (<replayed> replayed), <failed> failed, <skipped> skipped → <logs>`, and sets `process.exitCode = failed === undefined ? 0 : 1`.

## Reusable primitives

- `scripts/gate.ts:5` — imports `node:fs` (`existsSync`, `mkdirSync`, `rmSync`, `writeFileSync`; `appendFileSync` available from `node:fs`).
- `scripts/gate.ts:133` — existing `process.env["GITHUB_ACTIONS"] === "true"` guard for GitHub Actions integration.
- `test/helpers/gate-project.ts:62-84` — `project()` helper creates a scratch Vite Task project (`ok`, `broken`, `last`) and exposes `gate(args, extraEnv)` to test `scripts/gate.ts` with custom environment variables.

## Blast radius & 1-hop contracts

- `.github/workflows/ci.yml` — only file restoring/saving `node_modules/.vite/task-cache`; no `uses:` changes needed, so `.github/workflows/actions.lock` stays untouched.
- `scripts/gate.ts` — invoked by `package.json:55-56` (`gate` and `gate:changed`), tested by `test/gate.test.ts`; tracked as an input of `test:core` and `test:commands` in `config/run.ts:27`.
- `test/gate.test.ts:77-95` — existing `describe("a failure under GitHub Actions", ...)` block tests `GITHUB_ACTIONS: "true"` behavior.
- Public docs & living specs:
  - `specs/` — covers `[package]` CLI capabilities only; unaffected.
  - `CONTRIBUTING.md:29-30` and `.rulesync/rules/project.md:26-28` — high-level CI summaries remain accurate without edits unless cache semantics are explicitly documented there.
  - `git branch -a` confirms active release-please branch naming: `origin/release-please--branches--main--components--ownctx` (matches `release-please--`).

## Tests & fixtures

- `test/gate.test.ts` (Vitest project `core`, run via `npx vp test run --project core test/gate.test.ts` and included in `npm run gate:changed`).
- `test/helpers/gate-project.ts` — scratch project harness (`ok` exit 0, `broken` exit 3, `last` exit 0).
- Local workflow security lint: `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/`.

## Applicable rules

- `.rulesync/rules/lib-vite-plus.md` — `vite-plus@1.11.1` docs live in `node_modules/vite-plus/docs/`.
- `.rulesync/rules/tests.md` — test `scripts/gate.ts` behavior directly in `test/gate.test.ts` (no new test file); use `childEnv` / `scratch` helpers.
- `.rulesync/rules/project.md` — `[repository]` vs `[package]` target naming; run `gh actions-lock` only if `uses:` changes.

## Empirical verification (`vite-plus@1.11.1`)

Verified on `2026-12-22` in a scratch project running `node_modules/.bin/vp` (`vite-plus@1.11.1`) and inspecting `node_modules/.vite/task-cache/v24/cache.db` via `node:sqlite`:
1. Running only a failing task (`exit 2`): creates `v24/cache.db` with `cache_entries: 0, task_fingerprints: 0` (and `v24/last-summary.json` with `outcome.Failed`).
2. Running a passing task (`exit 0`): `cache_entries: 1, task_fingerprints: 1`.
3. Modifying that task to fail (`exit 1`) and running it twice: `cache_entries` stays `1`, `task_fingerprints` stays `1`, second failing run does NOT cache-hit.
4. Restoring the original passing file: exits `0` with `CacheHit` (`◉ cache hit, replaying`).

Matches `node_modules/vite-plus/docs/guide/cache.md:7`: only tasks exiting `0` write cache entries.

## Surprises & hidden coupling

- `ci.yml:64` `actions/upload-artifact@v7.0.2` uses `if: failure()`. In GitHub Actions, a passing `Save Vite Task cache` step after a failed `gate` step leaves the job status as `failure`, so `upload-artifact` continues to run unchanged.
- `ci.yml:12` cancels in-progress PR runs (`cancel-in-progress: ${{ github.event_name == 'pull_request' }}`). Using `if: success() || (failure() && ...)` avoids running `actions/cache/save` on cancelled runs (unlike bare `if: always()`).
- Because `vp run` only populates `node_modules/.vite/task-cache` entries on `exit 0`, gating failure-path saves on `passed > replayed` guarantees both that new entries exist AND that `node_modules/.vite/task-cache` exists on disk (preventing `Path Validation Error` when `gate` fails before any step passes or never runs).
