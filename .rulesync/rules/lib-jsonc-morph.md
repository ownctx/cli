---
targets: ["*"]
description: "jsonc-morph 0.4: pitfalls in this project"
globs: ["src/core/jsonc.ts", "src/core/jsonc.test.ts", "src/core/entries.ts"]
---

<!-- jsonc-morph, 0.4, 2026-11-26 -->

# jsonc-morph 0.4

- Pin it to an exact version — a 0.x minor may change the CST API the pinned edits of `src/core/jsonc.ts` rely on.
- Strip a leading BOM before `parse` and restore it on write — it throws on one.

<!-- remove when: jsonc-morph leaves package.json, or reaches 1.0 and the pin is reviewed. -->
