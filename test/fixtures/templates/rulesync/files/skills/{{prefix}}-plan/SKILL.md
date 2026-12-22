---
name: "{{prefix}}-plan"
description: "Frames a request and plans it in `{{changesFolder}}/`."
targets: ["*"]
{%- assign harnessIds = ownctx.harnesses | map: "id" -%}
{%- if harnessIds contains "claudecode" %}
claudecode:
  argument-hint: "<request>"
  when_to_use: "Before any code beyond a one-line edit."
{%- endif %}
---

# {{prefix}}-plan

Open the change folder under `{{changesFolder}}/`, then write the spec and the plan.
{%- if ownctx.modules contains "specs" %}

Follow the `{{prefix}}-specs` skill to write the spec as a delta to the living specs.
{%- endif %}

## Plan

Split the change into tasks, each with its owned files and its check.
{%- if ownctx.modules contains "decisions" %}

Follow the Plan step of the `{{prefix}}-decisions` skill: a decision that passes its tests gets a record.
{%- endif %}

## Hand-off

Get the developer's yes, then offer a fresh session to build.
