---
targets: ["*"]
description: "liquidjs 10: pitfalls in this project"
globs: ["src/features/template-render/**"]
---

<!-- liquidjs, 10.31, 2026-12-14 -->

# liquidjs 10

- Open a tag line with `{%-` right after a content line and close it with `%}`, never `-%}` — greedy trimming
  makes `-%}` eat the next line's indent and newline (`Head- a- b`), and `{%-` after a blank line eats that blank
  line too ([docs](https://liquidjs.com/tutorials/whitespace-control.html)).
- Give a tag line content or open it with `{%-` — a bare `{% tag %}` alone on its line leaves an empty line in
  the output.
- Test emptiness with `x != ""` or `x.size > 0`, never `{% if x %}` — `""`, `[]`, and `0` are truthy
  ([docs](https://liquidjs.com/tutorials/truthy-and-falsy.html)).
- Declare every key the template reads in the context; never cover one with `default` — under
  `strictVariables`, `default` and `contains` on an undefined key throw `UndefinedVariableError`
  ([docs](https://liquidjs.com/tutorials/options.html)).
- Add the template's path to a render error yourself — `UndefinedVariableError` names the line and column, not
  the file.
- Expect `render` to isolate scope: pass each variable a partial reads as an argument (`{% render "p", x: x %}`)
  ([docs](https://liquidjs.com/tags/render.html)).
- Wrap a literal `{{`, `{%`, or `${{ }}` in `{% raw %}…{% endraw %}` — output is raw, nothing is escaped, and
  `${{ x }}` evaluates `x`.

<!-- remove when: liquidjs leaves package.json. -->
