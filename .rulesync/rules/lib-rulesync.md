---
targets: ["*"]
description: "rulesync: pitfalls in ownctx's CLI and template"
globs: ["src/engines/rulesync/**", "src/features/init/**", "src/features/reconcile/**", "src/features/rulesync/**", "scripts/rulesync-*.ts"]
---

<!-- rulesync, verified 2026-12-18 -->

# rulesync

- Take a claim about rulesync from its docs first (`rulesync docs <page>`), never from memory or a tool's name; prove a
  behavior, and back an upstream report, in `node_modules/rulesync/dist` and with a generate into an empty scratch
  folder for every target the code writes for — its layout and schema have contradicted every guess here, and a
  generate into a copy of the host reports "up to date" while it hides a lost file.
- Treat `AGENTS.md` and `.agents/skills` as shared by Codex and Antigravity — `GEMINI.md` is Gemini
  CLI's, not Antigravity's project file.
- Omit the top-level `features` when `targets` is an object — rulesync then rejects the config.
- Name Antigravity's own active tool names in a hook matcher (`edit_file|write_file`) — rulesync's translation of
  `Edit|Write` emits `(?:edit_file|replace_file_content)|(?:write_file|write_to_file)` and omits `MultiEdit`, while
  Antigravity retires the legacy names.
- Expect `rulesync gitignore` to resolve `.git/info/exclude` only from a repository root, for a target
  with `gitignoreDestination: "gitexclude"` — it refuses a subdirectory.
- Delete a file rulesync no longer writes (a renamed skill's old folder) through ownctx's own reconcile, which
  deletes from its base the copies the next render drops (`src/features/rulesync/rulesync-reconcile-copies.ts`), and the copy
  of a source the base does not hold (this repository's own rules) manually after `npm run context`; never with `generate --delete` —
  documented to sweep every file in a generated directory that no `.rulesync/` source produces, so it deletes a
  team's own files too (`rulesync docs reference/cli-commands` § generate); with `delete` unset, a generate removes
  nothing while it reports "up to date". Since 44 it deletes a project's shared config file
  (`SHARED_USER_MANAGED_CONFIG_PATHS`: `.codex/config.toml`, `.claude/settings.json`) a write leaves blank, and a file
  it writes empty that opts into `shouldRemoveWhenPayloadEmpty` (OpenHands' project hooks file), each a `delete`
  file operation in the `generate --json` plan — a `hooks.jsonc` with no entries leaves `.claude/settings.json` its
  `$schema` and `"hooks": {}`, so it stays; when `--delete` or `--retire-targets` fails to remove a path,
  `generate --json` sets `data.hasFailedRemoval: true` and keeps `hasDiff: true`.
- Read `rulesync import --json`'s documented `success` and `warnings`, never its prose — it exits 0 after skipping a
  file, and after one rule's bad front matter drops every rule, which only `success: false` says.
- In Arch 2B (`--generated ignore`), `rulesync.local.jsonc` sets top-level `gitignoreDestination: "gitexclude"` while
  `rulesync.jsonc` omits `targets`; snapshot and restore tracked `.gitignore` byte-for-byte around `rulesync gitignore`
  (`src/features/rulesync/rulesync-plan.ts`) because a local `gitexclude` value otherwise strips tracked `.gitignore`
  entries for everyone.
- Leave `rulesync gitignore` unrestricted — `--features` moves `.agents/skills/` from the exclude file into
  `.gitignore`, which Antigravity then skips — and re-include a file its block ignores with a nested `.gitignore`
  (`test/fixtures/.gitignore`): it moves a `!path` line written after the block above it, and documents no place
  outside the block.
  <!-- evidence: the fixture's `CLAUDE.md`, never committed, turned the gate red on CI only, 2026-12-09;
  remove when: rulesync documents where a project's own lines stay -->
- Stub no `NODE_ENV` in a test: the `core` and `commands` setup (`test/helpers/test-setup.ts`) runs
  every spawned tool with the user's environment, without Vitest's `NODE_ENV=test`, under which rulesync's
  console logger prints nothing, its JSON logger drops errors, and `getHomeDirectory` throws (`isEnvTest`
  in its dist); a script run outside that setup sets its own (`scripts/rulesync-tables.ts`).
  <!-- evidence: two silencing catches rested on "rulesync is silent under NODE_ENV=test", 2026-12-04;
  remove when: rulesync stops reading NODE_ENV -->

<!-- remove when: rulesync leaves package.json, or a new rulesync major is adopted and these are re-checked. -->
