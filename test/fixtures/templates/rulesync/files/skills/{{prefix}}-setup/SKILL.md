---
name: "{{prefix}}-setup"
description: "Finishes the install inside the agent."
targets: ["*"]
disable-model-invocation: true
---

# {{prefix}}-setup

{% if ownctx.mode == "native" %}Edit the harness's own files under `{{ownctx.layout.skillsFolder}}`.{% else %}Edit the sources under `.rulesync/`, then regenerate the context.{% endif %}
Read [source.md](source.md) and [rulesync.md](rulesync.md).
