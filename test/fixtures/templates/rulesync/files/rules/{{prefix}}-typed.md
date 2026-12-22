---
targets: ["*"]
description: "{{prefix}} typed: the values set with --var"
---

# {{prefix}} — typed

- Reviewers: {{ reviewers }}
- Strict: {% if strictMode %}yes{% else %}no{% endif %}
- Languages: {{ languages | join: ", " }}
