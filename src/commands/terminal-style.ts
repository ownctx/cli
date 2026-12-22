// Semantic 16-color terminal styling (`brand/tokens.json` `terminal.cliRoles`) and pure output
// formatters. Every ANSI escape is gated on `stream.isTTY` (never coloring pipes under
// `FORCE_COLOR`, and honoring `NO_COLOR` via `node:util` `styleText`).
import { styleText } from "node:util";
import type { ReconcileEntry } from "../core/output.ts";
import type { Change } from "../core/tree.ts";

// Anchored in `brand/tokens.json` `terminal.cliRoles`.
const CLI_ROLES = {
  heading: "bold",
  command: "bold",
  accent: "cyan",
  info: "cyan",
  success: "green",
  warning: "yellow",
  danger: "red",
  muted: "dim",
  hint: "dim",
} as const;

type CliRole = keyof typeof CLI_ROLES;
type StyleFormat = Parameters<typeof styleText>[0];

/** A writable stream inspected for TTY and color capability; omit for plain off-TTY formatting. */
export type StyleStream = NodeJS.WritableStream & {
  readonly isTTY?: boolean | undefined;
  readonly hasColors?: (() => boolean) | undefined;
  readonly getColorDepth?: (() => number) | undefined;
};

const isTty = (stream: StyleStream | undefined): stream is StyleStream => stream?.isTTY === true;

/**
 * Styles `text` with semantic `role` for `stream`; returns plain `text` when `stream` is omitted
 * or not a TTY (even under `FORCE_COLOR`), and honors `NO_COLOR` via `node:util` `styleText`.
 */
export function styleRole(
  role: CliRole,
  text: string,
  stream?: StyleStream,
  options?: { readonly bold?: boolean | undefined },
): string {
  if (!isTty(stream)) return text;
  if (typeof stream.hasColors === "function" && !stream.hasColors()) return text;
  const base = CLI_ROLES[role];
  const format: StyleFormat = options?.bold === true && base !== "bold" ? [base, "bold"] : base;
  return styleText(format, text, { stream });
}

const PREVIEW_SIGIL = {
  create: { role: "success", label: "+ create" },
  update: { role: "warning", label: "~ update" },
  delete: { role: "danger", label: "- delete" },
} as const;

const PREVIEW_KINDS = ["create", "update", "delete"] as const;

function previewHeading(counts: readonly string[], stream: StyleStream | undefined): string {
  if (counts.length === 0) return styleRole("heading", "Preview:", stream);
  return `${styleRole("heading", "Preview", stream)} ${styleRole("muted", `(${counts.join(", ")})`, stream)}:`;
}

/** Formats a plan preview with per-kind summary counts, inline sigils, and optional `Then runs:`. */
export function formatPreview(
  changes: readonly Change[],
  commands: readonly string[] = [],
  stream?: StyleStream,
): string {
  const tally = { create: 0, update: 0, delete: 0 };
  for (const change of changes) tally[change.kind] += 1;
  const counts = PREVIEW_KINDS.filter((kind) => tally[kind] > 0).map(
    (kind) => `${tally[kind]} ${kind}`,
  );
  const tty = isTty(stream);
  const items = changes.map((change) => {
    const spec = PREVIEW_SIGIL[change.kind];
    return `  ${styleRole(spec.role, spec.label, stream)} ${change.path}`;
  });
  const thenRuns =
    commands.length === 0
      ? []
      : [
          styleRole("muted", "Then runs:", stream),
          ...commands.map((line) =>
            tty
              ? `  ${styleRole("muted", "$", stream)} ${styleRole("accent", line, stream)}`
              : `  ${line}`,
          ),
        ];
  return ["", previewHeading(counts, stream), ...items, ...thenRuns, ""].join("\n");
}

/**
 * Formats a unified diff block: `=== ` bold, `+++ `/`--- ` dim (matched before `+`/`-`), `@@ `
 * cyan, `+` green, `-` red on a TTY; returns identical plain text off-TTY.
 */
export function formatDiff(text: string, stream?: StyleStream): string {
  if (!isTty(stream)) return text;
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("=== ")) return styleRole("heading", line, stream);
      if (line.startsWith("+++ ") || line.startsWith("--- "))
        return styleRole("muted", line, stream);
      if (line.startsWith("@@ ")) return styleRole("info", line, stream);
      if (line.startsWith("+")) return styleRole("success", line, stream);
      if (line.startsWith("-")) return styleRole("danger", line, stream);
      return line;
    })
    .join("\n");
}

/**
 * Formats one warning line: on a TTY, strips an optional leading `Warning: `, renders a bold
 * yellow `!` prefix with yellow `Warning:`, and indents continuation lines by 2 spaces; off-TTY
 * preserves the exact raw text.
 */
export function formatWarning(line: string, stream?: StyleStream): string {
  if (!isTty(stream)) return line;
  const body = line.replace(/^Warning:\s*/i, "");
  const [first = "", ...rest] = body.split("\n");
  const prefix = `${styleRole("warning", "!", stream, { bold: true })} ${styleRole("warning", "Warning:", stream)}`;
  const head = first === "" ? prefix : `${prefix} ${first}`;
  return [
    head,
    ...rest.map((continuation) => (continuation === "" ? "" : `  ${continuation}`)),
  ].join("\n");
}

interface TemplateRow {
  readonly name: string;
  readonly official?: boolean | undefined;
  readonly format: string;
  readonly scope: string;
  readonly catalog: string;
  readonly categories: readonly string[];
  readonly fit: string | null;
  readonly source: string;
  readonly version: string | null;
  readonly description: string;
}

/**
 * Formats one `ownctx templates` row: bold name (plus cyan `[official]` badge when official), dim
 * metadata, indented description, and cyan `ownctx install <target>` on TTY; off-TTY includes
 * `official` in plain metadata and keeps the two-line plain format.
 */
export function formatTemplateRow(
  row: TemplateRow,
  stream?: StyleStream,
  command = `ownctx install ${row.official === true ? row.name : row.source}`,
): string {
  const tty = isTty(stream);
  const meta = [
    !tty && row.official === true ? "official" : "",
    row.format,
    row.scope,
    row.catalog,
    row.categories.join(", "),
    row.fit === null ? "" : `fits ${row.fit}`,
    row.version ?? "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
  if (!tty) {
    return [
      [row.name, meta, row.description].filter((part) => part !== "").join(" — "),
      `  ${command}`,
    ].join("\n");
  }
  const badge = row.official === true ? ` ${styleRole("accent", "[official]", stream)}` : "";
  const title = `${styleRole("heading", row.name, stream)}${badge}`;
  const header = meta === "" ? title : `${title}  ${styleRole("muted", meta, stream)}`;
  return [
    header,
    ...(row.description === "" ? [] : [`  ${row.description}`]),
    `  ${styleRole("accent", command, stream)}`,
  ].join("\n");
}

/**
 * Formats one reconcile summary line (`Merges`, `Leaves`, `Kept`, `Stages`): semantic sigils and
 * colors on TTY, exact plain text lines off-TTY.
 */
export function formatReconcileLine(entry: ReconcileEntry, stream?: StyleStream): string {
  const tty = isTty(stream);
  if (entry.kind === "stage") {
    return tty
      ? `${styleRole("warning", "! Stages", stream)} ${entry.path}${styleRole("muted", `: its merge conflicts, staged in ${entry.stagedIn}.`, stream)}`
      : `Stages ${entry.path}: its merge conflicts, staged in ${entry.stagedIn}.`;
  }
  if (entry.kind === "merge") {
    return tty
      ? `${styleRole("success", "✓ Merges", stream)} ${entry.path}${styleRole("muted", ": edited by the project, merged in place.", stream)}`
      : `Merges ${entry.path}: edited by the project, merged in place.`;
  }
  if (entry.kind === "leave") {
    return tty
      ? `${styleRole("muted", "· Leaves", stream)} ${entry.path} ${styleRole("muted", "deleted, as the project did.", stream)}`
      : `Leaves ${entry.path} deleted, as the project did.`;
  }
  return tty
    ? `${styleRole("muted", "· Kept", stream)} ${entry.path}${styleRole("muted", ": edited by the project and no longer rendered.", stream)}`
    : `Kept ${entry.path}: edited by the project and no longer rendered.`;
}
