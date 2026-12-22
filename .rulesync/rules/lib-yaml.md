---
targets: ["*"]
description: "yaml 2: pitfalls in this project"
globs: ["src/features/detect/detect-read.ts", "src/features/import/import-run.ts", "src/engines/rulesync/rulesync-rules.ts", "scripts/context-budget.ts", "test/helpers/front-matter.ts"]
---

<!-- yaml, 2, 2026-11-26 -->

# yaml 2

- Stringify front matter with `version: "1.1"`, `lineWidth: 0`, and `flowCollectionPadding: false` —
  rulesync reads it with js-yaml 4 (YAML 1.2 core plus timestamps), and quoting what 1.1 reads as
  another type covers that reader too.
- Read front matter back in tests with `frontMatter` (`test/helpers/front-matter.ts`), a YAML 1.1
  parse stricter than rulesync's js-yaml 4 reader: an unquoted `2026-11-25` is a Date and `12:30` is 750
  there, which yaml 2's default (1.2) hides.

<!-- remove when: yaml leaves package.json, or rulesync reads YAML 1.2. -->
