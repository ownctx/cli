---
type: ci
status: approved
summary: Save partial Vite Task caches on failing pull request gate runs and skip unchanged cache saves via GITHUB_OUTPUT counters.
paths: [.github/workflows/ci.yml, scripts/gate.ts, test/gate.test.ts]
topics: [ci, vite-plus, cache, gate]
---

# ci-pr-partial-task-cache

## Summary

When a `pull_request` CI run fails late in `npm run gate`, earlier steps that passed fresh were discarded because `Save Vite Task cache` only ran on `success()`, while 100%-replayed green runs still uploaded duplicate cache archives. `scripts/gate.ts` now appends its `passed`, `replayed`, `failed`, and `skipped` counters to `GITHUB_OUTPUT` under GitHub Actions, and `.github/workflows/ci.yml` saves the Vite Task cache only when new passes occurred (`passed != replayed`), including after non-cancelled `pull_request` gate failures.

## Approach

- Emit gate counters directly from `scripts/gate.ts` to `GITHUB_OUTPUT` when `GITHUB_ACTIONS === "true"` — keeps the runner as the single source of truth, makes `passed != replayed` fail-safe (`"" != ""` is `false`), and avoids YAML regex parsing of stdout.
- Gate both `success()` and `pull_request` gate failures on `steps.gate.outputs.passed != steps.gate.outputs.replayed` — since `replayed <= passed` always holds, inequality guarantees at least one fresh pass populated `node_modules/.vite/task-cache` and skips redundant uploads on fully replayed green runs.
- Keep the existing cache `key:` and single `restore-keys:` prefix without a PR-specific prefix or `release-please--` filter — GitHub Actions natively isolates `refs/pull/<n>/merge` and prioritizes it over `refs/heads/main`, while `release.yml` disables caching (`cache: false`).
- Require `failure() && steps.gate.outcome == 'failure'` on PR failure saves — `failure()` excludes cancelled runs (`cancel-in-progress`) and `steps.gate.outcome == 'failure'` skips failures before `npm run gate`.

## Review

- Start with `.github/workflows/ci.yml` (`Save Vite Task cache` condition and `id: gate`) to verify the cancellation, event, and `passed != replayed` guards alongside `upload-artifact`.
- Check `scripts/gate.ts` (`GITHUB_OUTPUT` append path) and `test/gate.test.ts` (pre-populated append, passing run, and skip branches).
