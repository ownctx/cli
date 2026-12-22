---
name: "{{prefix}}-check"
description: "Runs the gate."
targets: ["*"]
---

# {{prefix}}-check

Run `check-changed` and report the line each step printed.
{% for harness in ownctx.harnesses %}
{%- case harness.id %}
{%- when "claudecode" %}
- Claude Code: pass `model` (an alias) and `effort` in the spawn call.
{%- when "codexcli" %}
- Codex CLI: name the agent, model, and reasoning effort in the instruction.
{%- when "antigravity-cli" %}
- Antigravity CLI: pass `inherit` or `flash` in `invoke_subagent`'s `Model` argument.
{%- endcase %}
{%- endfor %}
