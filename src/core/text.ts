// Text and path normalizations every reader of the project's files shares.
import { sep } from "node:path";

/** `text` with LF line endings, as the render writes and compares it. */
export const lf = (text: string): string => text.replaceAll("\r\n", "\n");

/** A native path `/`-separated, as rulesync and the render name paths; a `\` legal in a POSIX name stays. */
export const sepToSlash = (path: string): string => path.split(sep).join("/");

/**
 * A path another tool printed, every `\` turned into `/` on any OS: rulesync 45 joins a skill's paths
 * with the native separator (rulesync's own `toPosixPath`).
 */
export const forwardSlashes = (path: string): string => path.replaceAll("\\", "/");

/** Code-point order: a comparison that does not depend on the machine's locale. */
export function byCodePoint(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** `names` as prose: "a", "a and b", "a, b, and c" (or "" when empty). */
export const listed = (names: readonly string[]): string =>
  names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, -1).join(", ")}, and ${names.at(-1) ?? ""}`;

/** A titled indented section for CLI previews/listings; empty when `lines` is empty. */
export const formatSection = (title: string, lines: readonly string[]): string[] =>
  lines.length === 0 ? [] : [`  ${title}`, ...lines.map((line) => `    ${line}`)];
