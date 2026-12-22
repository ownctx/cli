---
root: true
targets: ["*"]
description: "{{prefix}} core: the lanes and the skill index"
---

# {{prefix}} — working rules

The project rule ({{projectRule}}) adds the stack and the gate. Without it, offer `/{{prefix}}-setup` first.

- Plan a change with `/{{prefix}}-plan`, build it with `/{{prefix}}-build`, check it with `/{{prefix}}-check`.
- The context lives in {{contextPaths}}; the skills in `{{ownctx.layout.skillsFolder}}`.
{%- render "partials/modules.liquid", modules: ownctx.modules, prefix: prefix %}
