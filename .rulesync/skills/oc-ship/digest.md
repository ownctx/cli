# Digest

One concise file per change, written by `/oc-ship`. Its body (below front matter) is the pull or merge
request description. At archive, it moves with the change folder to
`changes/archive/<YYYY-MM-DD>-<type>-<slug>/`.

- **Front matter** (five single-line fields, inline arrays for `grep`):
  - `type`: `feat`, `fix`, `refactor`, `perf`, `docs`, `style`, `test`, `build`, `ci`, `chore`;
  - `status`: `open` (at ship), `approved` (at archive), or `abandoned`;
  - `summary`: one sentence (at most 25 words) using searchable nouns;
  - `paths`: top directories or files touched;
  - `topics`: a few searchable nouns (matching existing archive terms supplied by the caller).
- **Keep it concise**: omit empty sections; exclude run logs, agent stats, file lists already shown by the
  diff, and speculative follow-ups.

````markdown
---
type: feat
status: open
summary: <one sentence, at most 25 words>
paths: [<path>, <path>]
topics: [<topic>, <topic>]
---

# <slug>

## Summary
<two to four sentences: the problem and what exists now; "Closes #<n>" when linked; when stacked (`Base:` is
not `<main>`), optionally note the parent branch or PR, for example "Stacked on #<n>" or "Stacked on `<base>`">

## Approach
- <non-obvious decision that shaped the outcome> — <reason and alternative set aside>

## Review
- <files to read first and areas needing closest scrutiny>

## Verification
<manual verification or migration steps beyond the automated gate and CI>

## Breaking changes
- <what users or callers must update> — <migration step>
````

Double-quote any front-matter value holding a colon followed by a space, or a space followed by `#`.
