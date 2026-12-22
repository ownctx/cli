# Briefs

Read [writing.md](../oc-learn/writing.md#skills-and-briefs) before drafting a brief.

## Plan and spec review

Dispatch `oc-plan-reviewer` explicitly by name (`stronger · high` on Pass 1, `stronger · medium` on
Pass 2 delta).

```text
Review the pre-build plan and spec in changes/<folder>.

Read: spec.md, plan.md, research/code-map.md, and the codebase paths they name.
Mode: <Pass 1 — tag every Blocker/Major finding [localized] or [structural] | Pass 2 delta — prior confirmed
findings and what changed: <summary>>.
Sensitive: <yes — include Pre-mortem | no>.
Edit no file. Budget: at most <15 on Pass 1 | 8 on Pass 2 delta> tool calls.
Answer: confirmed Blocker/Major findings (or "clean — no Blocker/Major findings") in your standard Report format.
```
