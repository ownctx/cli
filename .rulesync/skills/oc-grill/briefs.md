# Briefs

Read [writing.md](../oc-learn/writing.md#skills-and-briefs) before drafting a brief.

- [Explorer](#explorer) · [Researcher](#researcher)

## Explorer

```text
Map the code that <change, in one sentence> touches, for changes/<folder>/research/code-map.md.

Start from: <seed paths, symbols, a route, an error message>.
Established: <fact — source>. Ruled out: <option — why>.
Find: entry points and incumbent pattern, reusable primitives, every reference to <symbols> and 1-hop
contracts with file:line, covering test files and fixtures, applicable scoped/library rules, affected public
docs (README.md, docs/, API docs), affected living specs in specs/, and relevant archived changes if prior history matters.
Scope: triage with native Glob/Grep or `git grep -l`/`rg -l` before targeted line-range reads, cap canonical
examples to 1–2, and skip unrelated fixtures or generated directories.
Read only; edit nothing. Budget: at most <N> tool calls; stop early on diminishing novelty, or emit a
`Status: BUDGET_HIT` partial handoff if stopping at budget with unmapped areas remaining.
Answer: condensed code-map.md slots (Area and incumbent, Reusable primitives, Blast radius & 1-hop contracts,
Tests & fixtures, Applicable rules, History and constraints, Surprises & hidden coupling, Unverified) with
file:line for every claim.
```

## Researcher

```text
Research <concept> for changes/<folder>/research/<concept>.md.

Goal: <what the broader change achieves, in one sentence>.
Question: <what the change needs to know, in problem-level words>.
Versions: <library> <installed version> (from <lockfile or manifest>).
Today: <YYYY-MM-DD>.
Established: <fact — source>. Ruled out: <option — why>.
Hypotheses: <each direction to test, as a claim the facts support or not>; omit when you have none.
Sources: official docs for the installed major first, then release notes and standards; community posts only
as flagged leads.
Read only; edit nothing. Budget: at most <S> searches / <N> fetches; verify 100% of Question first, then
spend at most 1–2 reserve searches on optional Gap leads.
Answer: verdicts on hypotheses (or candidate approaches with pros/cons and a recommendation to challenge),
each claim with its URL and unverified claims flagged, plus an optional capped `Overlooked requirements &
leads (at most 5 — OPTIONAL / NOT a requirement)` section of source-grounded Gap items as closed grill
decision candidates.
```
