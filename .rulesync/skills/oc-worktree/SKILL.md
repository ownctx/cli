---
name: "oc-worktree"
description: >-
  Creates, bootstraps, lists, and safely removes linked Git worktrees under `.worktrees/` for
  parallel changes across harnesses. Use when scoping a change to an isolated worktree, checking active
  worktrees, cleaning up after archive, or on "create a worktree", "list worktrees", "worktree status",
  "remove worktree", "clean up worktree".
targets: ["*"]
---

# oc-worktree

Linked Git worktrees live under `<main>/.worktrees/` so parallel changes run in
isolated checkouts without touching the main checkout or nesting worktrees. It uses plain `git worktree`
commands across any harness and defines no `WorktreeCreate` or `WorktreeRemove` hooks.

## Resolve the main checkout

Before creating, inspecting, or removing a worktree, resolve the main checkout root so linked worktrees are
never nested inside another linked worktree:

```bash
git worktree list --porcelain
git rev-parse --git-dir --git-common-dir
```

- The first `worktree <path>` entry of `git worktree list --porcelain` is `<main>`.
- When `--git-dir` and `--git-common-dir` resolve to different directories, the current session is already
  running inside a linked worktree.

## Create

Given a branch `<branch>` (for example `feat/foo`) and base ref `<base>` (default: up-to-date main branch):

1. Flatten `<branch>` into `<name>` by replacing `/` with `-` (`feat/foo` -> `feat-foo`), or use an explicit
   slug when given. Target path: `<main>/.worktrees/<name>`.
2. Check `git worktree list --porcelain`: if `<branch>` is already checked out in a worktree or the target
   path already exists, stop and report its path instead of overwriting it.
3. Ensure `<main>/.worktrees/.gitignore` exists and holds `*` (a single line) so linked worktrees
   stay ignored without editing the root `.gitignore`.
4. Create the linked worktree:
   - New branch: `git worktree add "<main>/.worktrees/<name>" -b "<branch>" "<base>"`
   - Existing branch: `git worktree add "<main>/.worktrees/<name>" "<branch>"`
5. Run [Bootstrap](#bootstrap) inside `<main>/.worktrees/<name>`, then report the created path,
   branch, and the `cd` command to open a fresh session in it.

## Bootstrap

`git worktree add` checks out tracked files only. Run these steps from `<main>/.worktrees/<name>`
and report each step's outcome (ran, skipped, or failed):

1. **Dependencies.** Install dependencies when required, using the install or worktree bootstrap command
   documented under `## Commands` in the project rule. Skip when the project needs no per-worktree install.
2. **Ignored local files.** Copy ignored local files from `<main>` into the new worktree (never overwrite
   tracked files or copy `.git`):
   - Files configured in the project rule (such as `.env*`).
   - Ignored files matching `<main>/.worktreeinclude`, if present (`.gitignore` glob syntax; copy ignored
     files only).
   - Local override files when present in `<main>` and ignored:
     `rulesync.local.jsonc`, `.rulesync.local/`, and `*.local.md`.
3. **Generated agent context.** Generated tool files are ignored or excluded in this repository, so
   regenerate them from the new worktree root using the project's `context` target (powered by
   `rulesync`: `rulesync generate` and `rulesync gitignore`). If `rulesync.jsonc`
   declares `sources`, run `rulesync install` before `rulesync generate` so `.curated/` files are fetched too.

## Status and list

When asked for active worktrees or parallel-change status:

1. Enumerate worktrees with `git worktree list --porcelain`.
2. For each worktree `<path>`, inspect:
   - **Branch** (or detached `HEAD`) and **git state**: `git -C "<path>" status --short --branch` for
     clean/dirty working tree and ahead/behind counts against its upstream or base branch.
   - **Active change plans**: read `Status:` (and task progress if present) from
     `<path>/changes/*/plan.md` (excluding `archive/`) whose `Branch:` header matches the worktree's
     checked-out branch, so inherited parent plans on a stacked branch are not reported as active on the child
     worktree.
3. Print one compact table with columns: `Worktree`, `Branch`, `Git state`, and `Active plans`. Mark the
   current session's worktree.

## Remove

Never remove a worktree silently, and never pass `--force` without explicit developer confirmation.

1. Resolve `<main>` and the target worktree `<path>` from `git worktree list --porcelain`.
2. **Active session guard.** If the current working directory is inside `<path>`, refuse to delete it so
   the active session does not lose its `cwd`. Print the exact command to run from `<main>` after leaving
   the session:

   ```bash
   cd "<main>" && git worktree remove "<path>"
   ```

3. **Uncommitted and unpushed checks.** Run `git -C "<path>" status --short` and check for commits not
   pushed to upstream or merged into the base branch (`git -C "<path>" log --oneline <base>..HEAD` and
   `@{u}..HEAD`). Report any dirty files or unpushed commits clearly before asking to proceed.
4. **Confirm and remove.** Ask for explicit confirmation (and separately confirm if `--force` is needed for
   dirty state), then run `git worktree remove "<path>"` from `<main>`. Run `git worktree prune` if stale
   worktree metadata remains. Ask before deleting the branch (`git branch -d <branch>`).

## Coexistence

- **Native harness worktrees.** This skill uses plain `git worktree` and defines no `WorktreeCreate` or
  `WorktreeRemove` hooks, so native harness worktree commands (such as Claude Code `--worktree` or desktop
  worktree modes) continue working unchanged. If the repository has a `.worktreeinclude` file, bootstrap
  reads it passively for ignored files.
- **Parallel work inside one change.** Use one linked worktree per parallel change; parallel tasks within
  the same change run in that worktree with disjoint owned files rather than spawning nested worktrees.
