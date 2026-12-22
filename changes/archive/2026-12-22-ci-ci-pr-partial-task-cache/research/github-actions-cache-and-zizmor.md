# Research — GitHub Actions cache scoping, `GITHUB_OUTPUT` on failure, and `zizmor 1.33.1`

Date: `2026-12-22`
Versions: `actions/cache/restore@v6.1.0`, `actions/cache/save@v6.1.0`, `zizmor 1.33.1` (`persona: regular`), `vite-plus@1.11.1`.

## Verdicts on hypotheses

- **H1 (Native ref-scope isolation & precedence) — Supported.**
  Official GitHub Actions dependency caching docs confirm that cache lookup exhausts exact `key`, partial `key`, and sequential `restore-keys` within the **current branch / PR ref scope** (`refs/pull/<n>/merge`) first, and only retries the sequence on the base/default branch (`refs/heads/main`) on a complete miss. Multiple partial matches pick the most recently created cache within that match step/scope. Consequently, a PR's cache on `refs/pull/<n>/merge` is always preferred over a newer cache on `refs/heads/main` even with an identical `restore-keys` prefix, and neither `main` nor other PRs can read a PR's cache. Adding a PR-specific key prefix (`...-pr-<n>-...`) + two-level `restore-keys` provides no additional isolation or precedence benefit when targeting `main`.
- **H2 (`GITHUB_OUTPUT` on failing steps & status check functions) — Supported with runner nuance.**
  - GitHub Actions `actions/runner` processes file commands (`$GITHUB_OUTPUT`, `$GITHUB_ENV`, etc.) in a `finally` / post-execution cleanup block after step execution, exposing `steps.<id>.outputs.*` to downstream conditional steps (`if: failure()`, `if: always()`, `if: !cancelled()`), provided the step writes to `$GITHUB_OUTPUT` *before* exiting non-zero (true for `scripts/gate.ts`, which runs as a single Node process and sets `process.exitCode = 1` at the end).
  - Caveat flagged in community reports: some containerized/self-hosted runner hook setups have historically dropped `$GITHUB_OUTPUT` on non-zero exit; standard GitHub-hosted `ubuntu-latest` (used by `ci.yml:16`) runs the native `actions/runner` lifecycle. Still worth confirming on the PR's CI run.
  - GitHub Docs recommend avoiding bare `if: always()` when cancellation should skip the step (`always()` runs even when cancelled, and `ci.yml:12` sets `cancel-in-progress: true` on `pull_request`). Using `if: success() || (failure() && ...)` runs on green runs and non-cancelled failures only (`failure()` is `false` when a job is cancelled).
- **H3 (`zizmor 1.33.1` under `persona: regular`) — Supported (and locally verifiable).**
  - Under `persona: regular`, `zizmor`'s `cache-poisoning` audit flags potentially compromised cache reads in release/deployment workflows and compromised cache writes on dangerous triggers (`pull_request_target`) or explicit `cache-mode: write`/`write-only` overrides. Saving cache on `pull_request` in `ci.yml` while `release.yml`'s `build` job sets `cache: false` matches neither trigger.
  - `zizmor`'s `template-injection` audit flags untrusted contexts (like `github.head_ref`) interpolated into execution sinks (`run:`, `actions/github-script`), not native YAML `if:` expressions evaluated by GitHub's expression engine.
  - Exact `zizmor 1.33.1` (`--persona regular`) is available locally via `mise x zizmor@1.33.1 -- zizmor --persona regular .github/workflows/` and currently reports `No findings to report. Good job! (1 suppressed)`.

## Local `vite-plus@1.11.1` docs verified

- `node_modules/vite-plus/docs/guide/cache.md:7` — Vite Task only caches tasks that exit with code `0`.
- `node_modules/vite-plus/docs/guide/github-actions-cache.md:107-108` — Pull requests from forks may have read-only cache tokens; in that case `actions/cache/save` warns and exits `0` without writing a cache entry.
- `node_modules/vite-plus/docs/guide/github-actions-cache.md:124-135` — Recommends rolling primary keys with `github.run_id` and `github.run_attempt` (avoiding immutable-key reservation conflicts on retries) plus an OS/arch restore prefix.

## Overlooked leads (OPTIONAL / NOT a requirement)

- **Cancellation safety**: `ci.yml:12` enables `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. Use `if: success() || (failure() && ...)` instead of bare `if: always()` so cancelled runs do not attempt partial cache saves.
- **Early-failure path guard**: If `npm ci` or `vp run context` fails before `gate` runs, or `gate` has 0 newly passed steps, `node_modules/.vite/task-cache` may not exist (causing `actions/cache/save` `Path Validation Error`). Gating failure saves on `steps.gate.outcome == 'failure'` and `passed > replayed` prevents this cleanly.

## Unverified

- Verbatim primary-source page bodies from `docs.github.com` and `docs.zizmor.sh` (search summaries returned Google grounding redirect URLs rather than raw page text).
- Exact tie-breaker order between base branch and default branch when a PR targets a non-default stacked base branch (current PR scope `refs/pull/<n>/merge` still wins first in both cases).
- Live `$GITHUB_OUTPUT` availability after `exit 1` on `ubuntu-latest` for this repo's exact `ci.yml` step — will be confirmed on the PR's CI run.
