---
targets: ["*"]
description: "docs: Diátaxis-Lite 3-Tier CLI Charter, style, spelling, punctuation, and wording for this repository's Markdown"
globs: ["README.md", "ARCHITECTURE.md", "CONTRIBUTING.md", "SECURITY.md", "docs/**", "specs/**"]
---

# docs

## Diátaxis-Lite 3-Tier CLI Charter

- **Three tiers**: organize public docs into **Start** (`README.md` and quickstart guides), goal-oriented **Guides**
  (user workflows rather than one file per subcommand), and **auto-generated Reference** (`docs/reference.md` and
  `docs/templates/manifest.md`).
- **Section-level Diátaxis compass**: apply Diátaxis at section level instead of creating standalone Explanation
  pages; fold 1–3 inline sentences of context ("why" or "when") into guides where a reader needs them.
- **Example-first, progressive disclosure**: lead every task section with the happy-path command and realistic
  output (or diff), then cover flags and edge cases; push exhaustive option tables, exit codes, and schemas to
  generated Reference.
- **Rule of 1**: keep each fact in one authoritative source and link to it; never restate auto-generated
  Reference or re-document external tools (`rulesync`, `git`, `npm`).
- **Security isolation**: keep security policy, threat scope, and reporting in `SECURITY.md` only — factual and
  concise, with no defensive essays or repeated disclaimers in `README.md` or `docs/`.

## Style and wording

- Write plain, active US English (`cspell` `en-US`: color, behavior, organization, canceled) and use the serial
  comma in lists of three or more items ("rules, skills, and subagents").
- Address the reader as `you` (never `we`) and use active voice in simple present tense; keep sentences short
  (one idea per sentence) and avoid future `will`.
- Put conditions and prerequisites before the instruction ("If X, run Y"), not after.
- Use sentence case for titles and headings, descriptive link text (never "here" or bare URLs), numbered lists
  for ordered steps, bullets for unordered items, and backticks for commands, paths, flags, and keys.
- Omit minimizing or marketing words (`simply`, `easily`, `seamless`, `seamlessly`, `powerful`); state what
  happens.
- Keep rationale self-contained across code, configs, workflows, rules, and docs: state non-obvious "why" inline
  instead of scattering `changes/` paths or ephemeral spec/task IDs (`R<digits>`, `Task #N`).
