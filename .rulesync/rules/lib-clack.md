---
targets: ["*"]
description: "@clack/prompts 1: pitfalls in this project"
globs: ["src/core/prompts.ts"]
---

<!-- @clack/prompts, 1, 2026-11-26 -->

# @clack/prompts 1

- Load and call it only when stdin and stdout are both TTYs, with its output on stderr — it hangs on EOF
  (clack issue 615), and stdout carries the `--json` document.
- Map a cancel to exit 130 — clack returns a cancel symbol, not an error.

<!-- remove when: @clack/prompts leaves package.json. -->
