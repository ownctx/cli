---
name: "{{prefix}}-implementer"
description: "The implementer: spawned by the lead with a brief."
targets: ["*"]
{%- assign harnessIds = ownctx.harnesses | map: "id" -%}
{%- if harnessIds contains "claudecode" %}
claudecode:
  model: opus
  effort: medium
{%- endif %}
{%- if harnessIds contains "codexcli" %}
codexcli:
  model_reasoning_effort: medium
{%- endif %}
{%- if harnessIds contains "antigravity-cli" %}
antigravity-cli:
  model: pro
{%- endif %}
---

# {{prefix}}-implementer

You are the implementer. Only your final report reaches the lead.
