// The entries a committed doc lacks, changes, or no longer has, named for the docs check's message.
import type { Docs } from "./docs-generate.ts";

// Each table row by its first cell, under its nearest heading; any other line by its own text.
function entriesOf(file: string, text: string): Map<string, string> {
  const entries = new Map<string, string>();
  let heading = "";
  for (const line of text.split("\n")) {
    if (line === "") continue;
    if (line.startsWith("#")) heading = line.replace(/^#+\s*/u, "").replaceAll("`", "");
    const first = /^\| ([^|]*?) \|/u.exec(line)?.[1];
    const name = first === undefined ? line.slice(0, 70) : first.replaceAll("`", "");
    entries.set(`${file}: ${heading} › ${name}`, line);
  }
  return entries;
}

/** The entries of `docs` that differ from the files `readText` gives (undefined for a missing one). */
export function stale(docs: Docs, readText: (path: string) => string | undefined): string[] {
  const entries: string[] = [];
  for (const [file, text] of Object.entries(docs)) {
    const want = entriesOf(file, text);
    const have = entriesOf(file, readText(file) ?? "");
    for (const [key, line] of want) {
      if (!have.has(key)) entries.push(`missing: ${key}`);
      else if (have.get(key) !== line) entries.push(`changed: ${key}`);
    }
    for (const key of have.keys()) if (!want.has(key)) entries.push(`outdated: ${key}`);
  }
  return entries;
}
