---
name: "oc-ship"
description: >-
  Versions a change: commits with a Conventional Commits message, runs the branch gate (`gate-ship`, cached
  `gate`, or `gate-changed`) when needed, writes a concise PR `digest.md`, pushes, opens the pull or merge
  request (draft for changes until archived, on plan approval or developer yes), and archives the change folder
  into `changes/archive/` (pushing and marking any draft PR/MR ready) on approval. Use when a task is
  ready to commit, a change is built, or a reviewed change is ready to archive: "commit", "ship it", "push",
  "open a PR", "open an MR", "archive".
targets: ["*"]
---

# oc-ship

Version a change cleanly: per-task commits during build, branch verification, concise PR digest, push, pull
or merge request, and archive on human approval. Ship never amends, rebases, force-pushes, merges, or skips
hooks (`--no-verify`).

**After a compaction**, re-read `plan.md` (§ Resume and header) and reply in `Language:`.

## Commit

1. **Stage explicitly.** Inside a confirmed plan, verify nothing is pre-staged
   (`git diff --cached --name-only` is empty), then stage only the caller's paths with `git add -- <paths>`
   (never `-A` or `.`) and verify `git diff --cached --name-only`. Outside a plan, commit what the developer
   already staged; if nothing is staged, say so and stop.
2. **Message** from `git diff --cached`: `type(scope): subject` (`feat`, `fix`, `refactor`, `perf`, `docs`,
   `test`, `build`, `ci`, `chore`, `style`), imperative lowercase subject without trailing period, concise
   body bullets only when why is non-obvious, lines under 100 characters. Project rule commit conventions win.
3. **Ask** showing the exact message unless the plan's approvals cover it or the caller already got a yes.
4. **Commit** via `git commit -F <temp file>`. If a commit-message hook rejects it, reword and retry; if a
   code hook fails, show its output and fix inside a plan or stop outside one.

Never add AI attribution (`Co-Authored-By`, "Generated with") to commits, pull/merge requests, or tags.

## Ship a built change

Honor `plan.md`'s `Approvals:` preset cleanly during automatic post-build shipping without asking to go past
its boundary (archiving always waits for the developer's word):

- **`commit, push, PR`**: run steps 1–6 (step 1 runs only when needed; set `plan.md` status to `shipped`,
  § Resume step `archive`; push and open a draft PR/MR automatically when `git remote` lists one remote, else
  ask a closed question naming branch and remote before pushing; report `shipped (draft) → <PR URL>`).
- **`commit, push`**: run steps 1–4 and 6 (step 1 runs only when needed; skip step 5 without asking to open a
  PR; keep `plan.md` status `built`, § Resume step `open PR`; push automatically when `git remote` lists one
  remote, else ask before pushing; report `pushed → <branch>` with the compare URL).
- **`commit`**: run steps 1–3 and 6 (skip step 1 when continuing directly from a green `/oc-build`
  with no edits outside `changes/`; skip steps 4–5 locally without asking to push or open a PR; keep
  `plan.md` status `built`, § Resume step `push`; report `built`).

`Approvals:` governs automatic post-build shipping only. A later explicit `/oc-ship` invocation (for
example "push" or "open PR") advances past the earlier preset boundary to the requested step, reusing the
existing `digest.md` if already written and updating `plan.md` status to `shipped` (step `archive`) once the
PR or MR opens. Outside a plan (or when `Approvals:` is absent), ask a closed question naming branch and
remote before pushing or opening a PR/MR.

1. **Check the branch.** Skip this step when continuing directly from a green `/oc-build` with no
   edits outside `changes/` and either under `Approvals: commit` (no push) or with no deferred steps
   and no [local `gate` trigger](../oc-gate/SKILL.md#when-to-run-gate-locally) left to run.
   Otherwise, before pushing (or on `trivial`, `bug`, or standalone `/oc-ship`), run `/oc-gate`
   once: `gate-ship` if § Gate of the project rule defines one, else cached `gate` when `gate-changed`
   defers steps or a [trigger](../oc-gate/SKILL.md#when-to-run-gate-locally) holds, else
   `gate-changed` (CI still runs every step). Stop on any new failure.
2. **Optional learning offer (silent by default).** Skip silently with zero questions and zero subagents when
   no concrete learning evidence occurred in this change. Only when concrete evidence occurred — (1) a new or
   version-bumped library lacking an up-to-date library rule, (2) a repeated failure or correction in this
   session that a check option, project-owned `PostToolUse` hook, or scoped rule
   (`globs:`) would prevent, or (3) a red `context-budget` — list each candidate in one line (target +
   evidence) and ask one closed question: apply via `/oc-learn` in this branch (one commit +
   `gate-changed`), or ship as-is.
3. **Digest.** Before writing `digest.md` in the change folder (when missing), load [digest.md](digest.md)
   and [archive.md § Search](archive.md#search) (set `status: open`, reuse existing archive terms for
   `topics:`, and add touched `specs/` capability names to `topics:`) — or reuse existing
   `digest.md` on a later explicit `/oc-ship` run. Update `plan.md` per the active preset or requested
   step (`Status: shipped`, § Resume step `archive` for `commit, push, PR` or once a PR/MR opens; keep
   `Status: built` with step `open PR` for `commit, push` or `push` for `commit`), and commit `digest.md` and
   `plan.md` if changed.
4. **Push**: `git push -u <remote> <branch>` the first time, `git push` after. If there is no remote, say so,
   skip steps 4 and 5, and report status `built`.
5. **Pull or merge request**:
   - Check for an existing open one first (`gh pr view <branch>`, `glab mr view <branch>`) and report its URL
     instead of opening a duplicate.
   - Use a commit-subject title suitable for a squash merge and the body of `digest.md` (below front matter,
     mapped to the project's PR template headings if present) as the description.
   - Target `<base>` from `plan.md`'s `Base:` branch (defaulting to `<main>` when `Base:` is `<main>` or no
     `plan.md` exists, as in `trivial` and `bug` lanes):
     - For the `change` lane, open as **draft** (until archived):
       `gh pr create --draft --base <base> --head <branch> --title "<title>" --body-file <file>` or
       `glab mr create --draft --target-branch <base> --title "<title>" --description-file <file> --yes`.
     - For `trivial` and `bug` lanes (no change folder and no archive step), omit `--draft` and open ready
       directly (`gh pr create --base <base> --head <branch> --title "<title>" --body-file <file>` or
       `glab mr create --target-branch <base> --title "<title>" --description-file <file> --yes`).
   - Without the CLI, print the title, description, and compare URL for the developer.
   - If a later explicit `/oc-ship` run opens the PR/MR after an earlier `commit` or `commit, push`
     stop, update `plan.md` to `Status: shipped` (§ Resume step `archive`) and commit `plan.md` if changed.
6. **End-of-session report.** Load [report.md](report.md#build-and-ship) and print **one** unified report in chat
   (status `shipped (draft) → <PR URL>` for `change`-lane draft PRs/MRs,
   `shipped → <PR URL>` for ready `trivial`/`bug` PRs/MRs, `pushed → <branch>` with compare URL, or `built`
   when local only), covering the full build and ship session without repeating `digest.md` verbatim.

For **stacked changes** (`Base:` is not `<main>`), merge bottom-up with source-branch deletion enabled so the
host automatically re-targets child PRs/MRs to `<main>` (where the host supports it, e.g. GitHub/GitLab;
otherwise re-target child PRs manually). If a stacked branch needs updates from its base or `<main>`, merge
forward rather than rebasing or force-pushing (`ship` stays non-destructive).

For **trivial** and **bug** lanes (no change folder), skip `digest.md`; load [digest.md](digest.md) and build
the PR description from the commits using its sections.

`/oc-learn` and its curator remain invocable on demand at any time without running automatically on
ship or archive.

## Archive

Keep the change folder until human review is complete. When the developer asks to archive the change, load
[archive.md](archive.md) and run it on the change's branch so the archive commit lands on the branch, pushes
per its procedure, and marks any open draft PR/MR ready for review.

After archiving or abandoning a change that used a linked worktree under `.worktrees/`, offer safe
cleanup via `/oc-worktree` (never delete silently; when running inside that worktree, print the
main-checkout `git worktree remove` command instead of deleting the active working directory).
