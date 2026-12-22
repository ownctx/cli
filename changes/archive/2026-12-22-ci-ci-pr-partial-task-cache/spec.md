# ci-pr-partial-task-cache — spec

Target: **[repository]**

## Problem

In `.github/workflows/ci.yml`, `Save Vite Task cache` runs only when `if: success()`. When a `pull_request`
run fails late in `npm run gate` (for example in `test:e2e`), all earlier gate steps that passed fresh in
that run are discarded, forcing subsequent pushes on the same PR to re-execute them. Conversely, green
re-runs or no-op commits where every step replayed from cache still upload a duplicate cache archive.

## Requirements

### Emit gate step counters to `GITHUB_OUTPUT` under GitHub Actions

- Scenario: Append counters on a failing gate run under GitHub Actions
  - WHEN `scripts/gate.ts` runs with `GITHUB_ACTIONS="true"` and `GITHUB_OUTPUT` set to a writable file path
    that already contains prior lines, and at least one step fails (for example `--full` with fresh passes,
    replayed passes, and a failure)
  - THEN `scripts/gate.ts` appends `passed=<n>`, `replayed=<n>`, `failed=<n>`, and `skipped=<n>` (preserving
    prior file contents) matching its summary line before exiting `1`.

- Scenario: Append counters on a passing gate run under GitHub Actions
  - WHEN `scripts/gate.ts` runs with `GITHUB_ACTIONS="true"` and `GITHUB_OUTPUT` set to a writable file path,
    and all selected steps pass
  - THEN `scripts/gate.ts` appends `passed=<n>`, `replayed=<n>`, `failed=0`, and `skipped=0` matching its
    summary line before exiting `0`.

- Scenario: Skip `GITHUB_OUTPUT` outside GitHub Actions or when unset
  - WHEN `scripts/gate.ts` runs with `GITHUB_ACTIONS` unset (even if `GITHUB_OUTPUT` is set), or with
    `GITHUB_ACTIONS="true"` and `GITHUB_OUTPUT` unset or empty
  - THEN `scripts/gate.ts` does not write to `GITHUB_OUTPUT` and exits normally with its gate exit code.

### Save Vite Task cache only when new passes occurred, including failing `pull_request` runs

- Scenario: Save partial cache on failing `pull_request` runs with new passes
  - WHEN `.github/workflows/ci.yml` executes `npm run gate` (step `id: gate`) on a `pull_request` event,
    `steps.gate.outcome == 'failure'`, the job is not cancelled (`failure()`), and at least one step passed
    fresh (`steps.gate.outputs.passed != steps.gate.outputs.replayed`)
  - THEN `Save Vite Task cache` runs `actions/cache/save@v6.1.0` using the existing primary key (scoped
    natively by GitHub Actions to `refs/pull/<n>/merge`), and `actions/upload-artifact@v7.0.2` (`if: failure()`)
    still uploads `.tmp/gate/`.

- Scenario: Skip cache save on failing `main`/`workflow_dispatch`, cancelled, early-failed, or 0-new-pass runs
  - WHEN a `ci.yml` run fails on `push` to `main` or `workflow_dispatch`, OR is cancelled (`cancel-in-progress`),
    OR fails before `gate` (`steps.gate.outcome != 'failure'`), OR finishes (green or red) with zero new passes
    (`steps.gate.outputs.passed == steps.gate.outputs.replayed`)
  - THEN `Save Vite Task cache` does not run.

- Scenario: Keep cache key schema, release isolation, and `zizmor` clean
  - WHEN `.github/workflows/ci.yml` is updated
  - THEN `Restore Vite Task cache` keeps its existing `key:` and single `restore-keys:` prefix (relying on
    GitHub Actions native ref-scope isolation and precedence), no `release-please--` branch-name filter is
    added (relying on `refs/pull/<m>/merge` isolation and `release.yml`'s `cache: false`), no `uses:` lines
    change, and `zizmor 1.33.1` (`--persona regular`) reports zero findings.

## Non-goals

- Changing `[package]` CLI code or living specs in `specs/` — this change is strictly `[repository]` CI and
  gate runner tooling.
- Adding a PR-specific cache key prefix (`-pr-<n>-`) or two-level `restore-keys` — GitHub Actions natively
  isolates `refs/pull/<n>/merge` and prioritizes it over `refs/heads/main`.
- Filtering `release-please--` head branches — speculative hardening redundant with native ref isolation
  and `release.yml`'s `cache: false`.
- Modifying `actions/cache` versions or `.github/workflows/actions.lock` — existing `@v6.1.0` pins remain
  unchanged.

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Append counters on a failing gate run under GitHub Actions | `npx vp test run --project core test/gate.test.ts` |
| Append counters on a passing gate run under GitHub Actions | `npx vp test run --project core test/gate.test.ts` |
| Skip `GITHUB_OUTPUT` outside GitHub Actions or when unset | `npx vp test run --project core test/gate.test.ts` |
| Save partial cache on failing `pull_request` runs with new passes | read of `.github/workflows/ci.yml` |
| Skip cache save on failing `main`/`workflow_dispatch`, cancelled, early-failed, or 0-new-pass runs | read of `.github/workflows/ci.yml` |
| Keep cache key schema, release isolation, and `zizmor` clean | `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/` and read of `.github/workflows/ci.yml` |
