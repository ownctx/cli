---
targets: ["*"]
description: "commander 15: pitfalls in this project"
globs: ["src/commands/program.ts", "src/commands/program-fail.ts", "src/commands/program-flags.ts"]
---

<!-- commander, 15, 2026-11-26 -->

# commander 15

- Call `exitOverride()` and `configureOutput()` on the root program before adding any subcommand — a
  subcommand copies the settings when it is created, so a late call leaves it exiting with commander's own
  code.
- Map every `CommanderError` except help and version to exit 2 — commander's default is 1, which the
  CLI keeps for refusals and conflicts.

<!-- remove when: commander leaves package.json. -->
