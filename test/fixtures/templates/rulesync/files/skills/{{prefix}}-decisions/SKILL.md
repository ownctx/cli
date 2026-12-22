---
name: "{{prefix}}-decisions"
description: "Records decisions in `{{decisionsFolder}}/`."
targets: ["*"]
---

# {{prefix}}-decisions

This module is on. Each record goes in `{{decisionsFolder}}/`{% if hasDecisions %}, indexed in its README{% endif %}.
