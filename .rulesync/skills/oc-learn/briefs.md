# Briefs

Write each brief below as [writing.md](writing.md#skills-and-briefs) says.

## Curator

```text
Curate this project's context for <changes/<folder>, or "the developer's request">.

Learn wrote: <each item with its file, line, and evidence>, or "nothing" (budget failed or developer asked).
Gate output: <summary line or `context-budget` failure excerpt>.
Context: the project rule, all scoped/library rules, and any edited skills.

For each hunk learn wrote: verify its cited evidence and give a verdict (keep, reword, move, or drop).
Then audit the context and report only proven issues:
- a `remove when:` condition that a command shows now holds;
- a glob matching no existing files, or matching files read by every task;
- a rule line already enforced by an automated check;
- an exact duplicate or direct contradiction between rules.

Never flag a line as unused (no tool tracks rule usage). Read-only; edit nothing. Budget: at most <N> tool
calls.
Answer: per-hunk verdicts, proven cleanups the lead can apply directly (with file:line and command evidence),
and any open conflicts for the developer.
```
