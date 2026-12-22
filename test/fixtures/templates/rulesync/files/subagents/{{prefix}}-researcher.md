---
name: "{{prefix}}-researcher"
description: "The researcher: spawned by the lead with a brief."
targets: ["*"]
{%- assign harnessIds = ownctx.harnesses | map: "id" -%}
{%- if harnessIds contains "claudecode" %}
claudecode:
  model: haiku
  effort: medium
  tools:
    - Read
    - Grep
    - Glob
{%- endif %}
{%- if harnessIds contains "codexcli" %}
codexcli:
  model_reasoning_effort: medium
{%- endif %}
{%- if harnessIds contains "antigravity-cli" %}
antigravity-cli:
  model: flash
  tools:
    - read_file
{%- endif %}
---

# {{prefix}}-researcher

You are the researcher. Only your final report reaches the lead.
