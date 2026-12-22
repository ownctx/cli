// The Markdown the generated docs are written in: tables and wrapped paragraphs.

// A `<placeholder>` outside a code span would read as inline HTML (MD033): its `<` is escaped.
const unHtml = (text: string): string =>
  text
    .split(/(`[^`]*`)/u)
    .map((part, index) =>
      index % 2 === 1 ? part : part.replaceAll(/<(\w[\w-]*)>/gu, String.raw`\<$1>`),
    )
    .join("");

const cell = (text: string): string =>
  unHtml(text.replaceAll("|", String.raw`\|`).replaceAll(/\s*\n\s*/gu, " "));

// Lines of at most 110 characters, since a paragraph is linted at 120 (tables are not).
export function wrap(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/u)) {
    const last = lines.length - 1;
    if (last >= 0 && `${lines[last]} ${word}`.length <= 110) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}
const row = (...cells: readonly string[]): string =>
  `| ${cells.map((text) => cell(text)).join(" | ")} |`;
export const table = (head: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  row(...head),
  row(...head.map(() => "---")),
  ...rows.map((cells) => row(...cells)),
];
