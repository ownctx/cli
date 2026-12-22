---
name: "oc-learn"
description: >-
  On-demand context learning and curation: turns a proven lesson into a check option, hook, directory-scoped
  rule (`globs:`), or section of an existing skill; writes or updates a library rule; or curates context with
  a fresh reviewer. Use on demand when the developer says "remember this", "from now on", "add a rule",
  "curate context", or when `context-budget` fails or a library rule needs updating.
targets: ["*"]
---

# oc-learn

Run this skill **on demand** (or when accepted from `/oc-ship`'s evidence-gated offer) when a proven
lesson warrants a durable guardrail, when a library needs a version-stamped rule, or when context needs
curation. Every lesson goes into the cheapest enforcing form — never into an always-on catch-all file.

Load [writing.md](writing.md) before writing or editing a rule, skill, or brief; load [briefs.md](briefs.md)
before running [§ Curate](#curate).

Agents: `oc-explorer` (where a library is used), `oc-researcher` (pitfalls at the installed
version), and `oc-reviewer` (on-demand curator, [§ Curate](#curate)).

## 1. State the lesson and check evidence

State the lesson in one line: action, object, scope, and a one-clause reason.

Write a rule, hook, or skill section only when backed by either:

- a repeated occurrence in the codebase or archived changes
  ([archive.md § Search](../oc-ship/archive.md#search)), or
- the developer's explicit "from now on" / "remember this".

A single proven incident can turn on an existing linter/type-checker option, or stay in the PR digest. Ask a
closed question before adding a new script, test, or gate step.

## 2. Choose the cheapest enforcing form

Pick the first level of [the funnel](writing.md#the-funnel) that enforces the lesson:

- **Check option** (linter rule, type/compiler flag; new script/test asked first).
- **Project-owned `PostToolUse` hook** (only when it must run on every edit tool call).
- **Directory-scoped rule** (`.rulesync/rules/<area>.md`) with `globs:`
  matching the directories it governs.
- **Section of an existing skill** whose step runs the procedure.

Read existing rules at that scope first: update an existing line rather than duplicating it, and ask if two
sources conflict.

## 3. Write and verify

Write the change with an evidence and `remove when:` comment ([writing.md](writing.md#rule-files)). Ask a
closed question first before adding a new script/test/gate step, weakening a check, or deleting a rule whose
obsolescence cannot be shown by a command.

Verify before finishing:

- Confirm every new or edited scope/glob matches existing files.
- Run the project's `context` target to regenerate tool files from `.rulesync/`.
- Run the affected check (and `context-budget` if configured).

Note that a running session keeps the context it loaded: new rules take effect on the next session.

## 4. Library rules

When adding or updating a library rule (`.rulesync/rules/lib-<library>.md`), read
the installed version from the lockfile or package manager output (never version ranges). Stamp the rule with
`<!-- <library>, <version>, <YYYY-MM-DD> -->` and scope it to the directories using that library:

- If the package ships version-matched docs or vendor agent guidance, point to it and restate nothing.
- Otherwise, spawn `oc-researcher` (`faster · medium`,
  [templates.md](../oc-plan/templates.md#models-and-effort)) for breaking changes/pitfalls at the
  installed version and write at most ~15 concise pitfall lines, approved by the developer as a closed
  question first.

## Curate

Run curation when `context-budget` fails or when the developer asks to curate context. Load
[briefs.md](briefs.md#curator) and dispatch a fresh `oc-reviewer` (`stronger · medium`,
[templates.md](../oc-plan/templates.md#models-and-effort)). Apply proven cleanups (expired
`remove when:`, broken globs, lines already enforced by checks, exact duplicates) and ask before deleting or
re-scoping ambiguous lines. Keep lines whose lack of use cannot be proven.
