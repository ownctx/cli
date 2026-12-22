# Research — Developer onboarding, README depth & CLI self-discovery

Sources inspected via `oc-researcher` (2026-12-22): `clig.dev`, `diataxis.fr`, Evil Martians OSS README guidance, `shadcn/ui` CLI docs, progressive-disclosure developer UX articles.

## Verdicts on hypotheses

- **H1 (Shrink README strictly to core differentiators + quick start + pointers)** — **Supported**:
  - Evil Martians ("progressive JPEG" README) and progressive-disclosure UX confirm developers skim READMEs rather than read linearly: cut badge walls, flag matrices, architecture deep dives, and enterprise detail from README; lead with plain-language *what & why*, immediate differentiators, one quick-start command, and links to deeper docs.
- **H2 (Cut detailed explanations in secondary `docs/` assuming developers self-discover via `--help`, prompts, or generated files)** — **Contradicted**:
  - `diataxis.fr` separates Reference (`--help`, auto-generated `docs/reference.md`) from Explanation (*why* / mental model) and How-to guides (multi-step workflows). `--help` cannot substitute for conceptual explanation or day-2 workflows.
  - `clig.dev` explicitly pairs concise terminal `--help` (with examples) with searchable web/written docs and recommends linking from `--help` to web doc anchors.
  - Progressive disclosure *defers* Layer 2/3 docs behind links — it does not delete them.
- **H3 (Repo-writing CLIs require an explicit pre-execution trust & mental-model contract)** — **Supported**:
  - `shadcn/ui` (the canonical CLI that writes plain files directly into a user's Git repo) keeps five trust pillars explicit outside flag reference: (1) ownership model ("own the code, no runtime lock-in"), (2) files written, (3) edit-safe upgrades (`--diff` / `--dry-run`), (4) uninstall/detach path, and (5) Git as safety net.

## Exact boundary: Cut vs. Keep Explicit

| Surface | Cut / delegate to CLI & `docs/reference.md` | Keep explicit |
| --- | --- | --- |
| `README.md` | Full flag catalogs, edge-case matrices, MDM deep dives, dual directory trees, internal template machinery | Plain-language *what & why* + core differentiators, minimal quick start, trust snapshot (own your files, 3-way merge diff, detach/undo), scannable command map, links to `docs/` |
| Secondary `docs/` | Duplicated flag tables, option syntax, error-code catalogs, and schema lists already in `--help` / `docs/reference.md` | Mental model & *why* (Explanation), multi-step workflows (How-to), what each command writes/touches, explicit links at every step (no implicit leaps), failure/conflict recovery |
| CLI (`--help`, prompts, `--dry-run`/`--diff`) | Long prose essays and comparisons | Concise summary, 1–2 examples, exact flags/defaults, previews, actionable errors, and deep-links to `docs/` anchors |

## Unverified
- Claims come from `search_web` summaries (no standalone raw page fetch in subagent harness); no controlled A/B conversion numbers were retrieved.
