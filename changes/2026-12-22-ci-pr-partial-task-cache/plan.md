# ci-pr-partial-task-cache — plan

Status: in progress 2026-12-22 · Lane: change
Base: `main` @ e32f255 · Branch: `ci/pr-partial-task-cache`
Models: stronger = Gemini Neon; faster = Gemini Helium · Approvals: commit, push, PR
Language: French

## Resume
- Read first: `spec.md`, then this file's tasks and decision log.
- Done: Opened branch `ci/pr-partial-task-cache`, resolved facts & research, completed grill, wrote `spec.md` and `plan.md`, passed `oc-plan-reviewer` Pass 1 (clean), confirmed plan & `commit, push, PR` approvals; completed Task #1 (`f3b8eb6`, `scripts/gate.ts` + `test/gate.test.ts`) and Task #2 (`.github/workflows/ci.yml`, `zizmor` clean, `gate:changed` green).
- Next: Final whole-change review (§ 3) and /oc-ship.
- Step: build.

## Tasks
| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Emit gate counters to `GITHUB_OUTPUT` under GitHub Actions | done | `scripts/gate.ts`, `test/gate.test.ts` | — | `npx vp test run --project core test/gate.test.ts` | faster · high |
| 2 | Save partial Vite Task cache on PR gate failures and skip no-op saves in CI | done | `.github/workflows/ci.yml` | 1 | `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/` and read of `.github/workflows/ci.yml` | faster · medium |

### #1 Emit gate counters to `GITHUB_OUTPUT` under GitHub Actions
- **Scenarios**: Append counters on a failing gate run under GitHub Actions; Append counters on a passing gate run under GitHub Actions; Skip `GITHUB_OUTPUT` outside GitHub Actions or when unset
- **Anchors**:
  - `scripts/gate.ts:5` (`node:fs` imports — add `appendFileSync`), `scripts/gate.ts:117-141` (`count = { passed, replayed, failed, skipped }`, `GITHUB_ACTIONS === "true"` check at `:133`, summary + `process.exitCode` at `:137-141`).
  - `test/gate.test.ts:77-95` (`describe("a failure under GitHub Actions", ...)` — extend with `GITHUB_OUTPUT` assertions; no new test file).
  - `test/helpers/gate-project.ts:62-84` (`project()` and `gate(args, extra)` helper).
  - Rules: `.rulesync/rules/tests.md`, `.rulesync/rules/lib-vite-plus.md`.
- **Deliverables**:
  - In `scripts/gate.ts`, after computing `{ passed, replayed, failed: failures, skipped }`, if `process.env["GITHUB_ACTIONS"] === "true"` and `process.env["GITHUB_OUTPUT"]` is non-empty, append `passed=<n>\nreplayed=<n>\nfailed=<n>\nskipped=<n>\n` via `appendFileSync`.
  - In `test/gate.test.ts`, extend the GitHub Actions suite to verify: (a) failing `--full` run with fresh + replayed passes appends the four counters to a pre-populated `GITHUB_OUTPUT` file while preserving prior lines and exiting `1`; (b) passing run appends the four counters and exits `0`; (c) `GITHUB_OUTPUT` is untouched when `GITHUB_ACTIONS` is absent; (d) unset/empty `GITHUB_OUTPUT` with `GITHUB_ACTIONS="true"` does not throw.

### #2 Save partial Vite Task cache on PR gate failures and skip no-op saves in CI
- **Scenarios**: Save partial cache on failing `pull_request` runs with new passes; Skip cache save on failing `main`/`workflow_dispatch`, cancelled, early-failed, or 0-new-pass runs; Keep cache key schema, release isolation, and `zizmor` clean
- **Anchors**:
  - `.github/workflows/ci.yml:46-70` (`Restore Vite Task cache`, `npm run gate` at `:56`, `Save Vite Task cache` at `:57-62`, `actions/upload-artifact@v7.0.2` at `:64-70`).
  - `.github/workflows/ci.yml:10-12` (`cancel-in-progress: ${{ github.event_name == 'pull_request' }}`) and `.github/workflows/release.yml:54-61` (`cache: false`).
  - Rules: `.rulesync/rules/project.md` (CI & `zizmor`).
- **Deliverables**:
  - Add `id: gate` to the `npm run gate` step in `.github/workflows/ci.yml`.
  - Update `Save Vite Task cache` `if:` to `(success() || (failure() && github.event_name == 'pull_request' && steps.gate.outcome == 'failure')) && steps.gate.outputs.passed != steps.gate.outputs.replayed`, with a concise inline comment explaining the `replayed <= passed` invariant, cancellation safety, and native `refs/pull/<n>/merge` + `release.yml` isolation.
  - Keep `key:`, `restore-keys:`, `uses:` pins, and `upload-artifact` unchanged; verify locally with `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/`.

## Decision log
| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| Does a failing `vp run` write cacheable or corrupt entries to Vite Task's cache? | No — only tasks exiting `0` write SQLite cache entries | Empirically verified on `vite-plus@1.11.1`: failing task leaves `cache_entries: 0`, breaking a cached task leaves prior entries intact and never replays failures | `research/code-map.md`, `node_modules/vite-plus/docs/guide/cache.md:7` |
| When should a failing `pull_request` run save a partial cache? | Only when `steps.gate.outcome == 'failure'` (non-cancelled `failure()`) and at least one step passed fresh (`passed > replayed`) | Avoids re-uploading an unchanged restored cache, guarantees `node_modules/.vite/task-cache` exists, and avoids orphan saves on `cancel-in-progress` cancellation | the developer, 2026-12-22; `research/github-actions-cache-and-zizmor.md` |
| Should `passed != replayed` also gate green (`success()`) saves? | Yes — apply `passed != replayed` to both `success()` and `pull_request` failure | Avoids uploading duplicate immutable cache archives on 100%-replayed green re-runs or no-op commits and simplifies the `if:` expression | the developer, 2026-12-22 |
| How should gate counters be exposed to `.github/workflows/ci.yml`? | Emit `passed`, `replayed`, `failed`, `skipped` from `scripts/gate.ts` to `$GITHUB_OUTPUT` when `GITHUB_ACTIONS === "true"` | Single source of truth alongside existing `GITHUB_ACTIONS` handling, testable in `test/gate.test.ts`, and `passed != replayed` is fail-safe (`"" != ""` is `false`) with zero YAML regex parsing | the developer, 2026-12-22; `research/code-map.md` |
| Should `ci.yml` add an explicit `-pr-<n>-` key prefix and two-level `restore-keys`? | No — keep existing `key:` and single `restore-keys:` prefix | GitHub Actions natively isolates `refs/pull/<n>/merge` and prioritizes current PR scope over `refs/heads/main` without extra key complexity | the developer, 2026-12-22; `research/github-actions-cache-and-zizmor.md` |
| Should `ci.yml` exclude `release-please--*` head branches on failure? | No — drop the filter as speculative hardening | `ci.yml` already saves cache on green `release-please` PRs, `refs/pull/<m>/merge` is isolated from `main`/other PRs, and `release.yml`'s `build` job disables caching (`cache: false`) | the developer, 2026-12-22; `research/code-map.md` |
