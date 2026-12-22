// A file's front matter, split from its body without parsing it: the YAML options every reader shares,
// and the fence a template file, a rule, or a skill opens with.
/** The options front matter is parsed with: YAML 1.1, stricter than rulesync's reader. */
export const YAML_READ = { version: "1.1" } as const;

const FENCE = /^---\n([\s\S]*?)\n---(?=\n|$)/u;

/**
 * `text`'s front matter: `fence` from the opening `---` to the closing one, `yaml` between them, and
 * `body`, the text after the closing `---`; null when `text` (LF) has none.
 */
export function splitFrontMatter(
  text: string,
): { readonly fence: string; readonly yaml: string; readonly body: string } | null {
  const match = FENCE.exec(text);
  if (match === null) return null;
  return { fence: match[0], yaml: match[1] ?? "", body: text.slice(match[0].length) };
}
