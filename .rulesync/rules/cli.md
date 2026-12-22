---
targets: ["*"]
description: "cli: non-blocking behavior without security guarantees, keeping docs true, reusing helpers"
globs: ["src/commands/**", "src/features/**", "src/engines/**", "src/core/schemas/**"]
---

# cli

- Keep the CLI non-blocking and without security guarantees: add no hostile-input guards (symlink/`lstat` checks on
  project files, secret-scanning heuristics, Unicode scanners), and prefer a warning, an explicit flag, or delegating
  to `git`/`rulesync` over a hard refusal that blocks team workflows; keep only the non-official template trust listing
  as a review aid before writing untrusted template code — with one opt-in carve-out: when IT deploys `managed.json`,
  enforce its `policy` (source allowlist/blocklist, choice narrowing/locking, `officialCatalog: false`,
  `communityCatalog: false`, `allowNoMetadata: false`, and `allowUntrusted: false`) with exit `1`
  (`POLICY_VIOLATION`) on write commands while keeping remediation commands (`uninstall`, `detach`) and read-only
  `status` (`POLICY_DRIFT` warnings) non-blocking.
- Update `README.md` and the hand-written pages under `docs/` (excluding generated `reference.md` and
  `docs/templates/manifest.md`) in the commit that changes a behavior the CLI shows (a command, a flag, a
  file it writes, a refusal, a template rule), and grep them for each claim it breaks — "writes only", "nothing
  else", "Through git", "offline", and "no network" after a new fetch or a write outside the project, and the old
  setting after a test's setup had to change to pass; their prose is not generated, so it would describe a product
  that no longer exists; `docs/reference.md` and `docs/templates/manifest.md` come from
  `npm run docs:write`.
  <!-- evidence: security.md, install.md, the proxy in `.npmrc`, and a plan's "no network" kept describing the old
  fetches after the engines refactor, 2026-12-07 to 2026-12-09; remove when: that prose is generated from the code -->
- Before writing a helper, grep `src/` for an existing one, and before writing a parser of a format, for the
  format's literals — `withTemp`, `isRootRule`, the JSONC edit helper, the `check-ignore` parser, and
  rulesync's ignore markers were each rewritten at least once.
  <!-- evidence: the ignore markers `rulesync-ignore-block.ts` holds were rewritten beside it, 2026-12-09;
  remove when: knip or a lint rule flags a duplicated helper -->
- Look a name from a user, a record, or an index up in a parsed JSON record with `Object.hasOwn`,
  not `record[name]` or `in` — an inherited key such as `constructor` passes a lowercase name
  pattern and crashed the index lookup.
  <!-- evidence: a review found the index lookup crashing on `constructor`, 2026-12-05;
  remove when: a lint rule refuses a computed lookup on a parsed record -->
