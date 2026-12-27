---
targets: ["*"]
description: "docs: Diátaxis-Lite 3-Tier CLI Charter, style, spelling, punctuation, and wording for this repository's Markdown"
globs: ["README.md", "ARCHITECTURE.md", "CONTRIBUTING.md", "docs/**", "specs/**"]
---

# docs

## Diátaxis-Lite 3-Tier CLI Charter

- **Three tiers**: organize public docs into **Start** (`README.md` and quickstart guides), a dedicated
  `docs/commands.md` hub plus goal-oriented **Guides** (user workflows rather than one file per subcommand),
  and **auto-generated Reference** (`docs/reference.md` and `docs/templates/manifest.md`).
- **Section-level Diátaxis compass**: apply Diátaxis at section level instead of creating standalone Explanation
  pages; fold 1–3 inline sentences of context ("why" or "when") into guides where a reader needs them.
- **Cut-vs-keep boundary**: keep `README.md` lean and highlight-first (core strengths and trust pillars);
  cut duplicated flag tables, schema dumps, and error-code walls from workflow guides in favor of `--help` and
  generated `docs/reference.md`. Keep pre-execution trust explanations, mental models, and multi-step
  workflows explicit with zero implicit steps: explain how each step works or link directly to its exact
  section.
- **Benefit-first, example-first**: lead with user benefits before internal mechanics; lead every task
  section with the happy-path command and realistic output (or diff), then cover flags and edge cases.
- **Rule of 1**: keep each fact in one authoritative source and link to it; never restate auto-generated
  Reference or re-document external tools (`rulesync`, `git`, `npm`).
- **Security isolation**: keep security policy, threat scope, and reporting in
  [`ownctx/.github/SECURITY.md`](https://github.com/ownctx/.github/blob/main/SECURITY.md) only — factual and
  concise, with no defensive essays or repeated disclaimers in `README.md` or `docs/`.

## Style and wording

- Write plain, active US English (`cspell` `en-US`: color, behavior, organization, canceled) and use the serial
  comma in lists of three or more items ("rules, skills, and subagents").
- Use plain-English terms in prose (`"AI coding agent"`), matching `brand/README.md`; reserve
  `"harness"` for `--harness` CLI flags and `.ownctx/record.json` keys, and `"tool"` for CLI programs (`git`,
  `npm`, `rulesync`) or agent tool classes.
- Address the reader as `you` (never `we`) and use active voice in simple present tense; keep sentences short
  (one idea per sentence) and avoid future `will`.
- Put conditions and prerequisites before the instruction ("If X, run Y"), not after.
- Use sentence case for titles and headings, descriptive link text (never "here" or bare URLs), numbered lists
  for ordered steps, bullets for unordered items, and backticks for commands, paths, flags, and keys.
- Omit minimizing or marketing words (`simply`, `easily`, `seamless`, `seamlessly`, `powerful`); state what
  happens.
- Keep rationale self-contained across code, configs, workflows, rules, and docs: state non-obvious "why" inline
  instead of scattering `changes/` paths or ephemeral spec/task IDs (`R<digits>`, `Task #N`).
