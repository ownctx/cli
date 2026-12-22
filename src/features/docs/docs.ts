// Bundled authoring documentation and JSON Schemas read directly from the installed package's
// `PACKAGE_ROOT` (`docs/templates/*.md` and `schemas/*.json`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError } from "../../core/output.ts";
import { PACKAGE_ROOT } from "../../core/package-root.ts";
import { lf } from "../../core/text.ts";

/** Metadata for one bundled documentation topic or JSON Schema. */
export interface DocEntry {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Path relative to `PACKAGE_ROOT`, `/`-separated. */
  readonly file: string;
}

/** A bundled documentation topic or JSON Schema with its UTF-8 file contents. */
export interface DocContent extends DocEntry {
  readonly content: string;
}

const DOC_TOPICS: readonly DocEntry[] = [
  {
    id: "first-template",
    title: "Your first template",
    summary: "Build a minimal standalone template, preview it with render, and install it.",
    file: "docs/templates/first-template.md",
  },
  {
    id: "authoring",
    title: "Author a template",
    summary: "Folder layout, files[] entries, modules, variables, ownctx.* values, and Liquid.",
    file: "docs/templates/authoring.md",
  },
  {
    id: "manifest",
    title: "Manifest reference",
    summary: "Every manifest.json key, type, constraint, and default.",
    file: "docs/templates/manifest.md",
  },
  {
    id: "formats",
    title: "Template formats",
    summary: "Choose native harness formats vs rulesync format, declarative JSON merge, and hooks.",
    file: "docs/templates/formats.md",
  },
  {
    id: "catalog",
    title: "Host a catalog repository",
    summary: "Catalog layout, entries, caching behavior, and publishing conventions.",
    file: "docs/templates/catalog-repository.md",
  },
  {
    id: "test-and-publish",
    title: "Test and publish a template",
    summary:
      "Test renders and upgrades, version templates, and distribute via folder, npm, or Git.",
    file: "docs/templates/test-and-publish.md",
  },
];

const SCHEMA_TOPICS: readonly DocEntry[] = [
  {
    id: "manifest",
    title: "Manifest JSON Schema",
    summary: "JSON Schema validating a template's manifest.json.",
    file: "schemas/manifest.json",
  },
  {
    id: "catalog",
    title: "Catalog JSON Schema",
    summary: "JSON Schema validating a template catalog's catalog.json.",
    file: "schemas/catalog.json",
  },
  {
    id: "catalog-entry",
    title: "Catalog Entry JSON Schema",
    summary:
      "JSON Schema validating a catalog entry under templates/<namespace>/<format>/<id>.json.",
    file: "schemas/catalog-entry.json",
  },
  {
    id: "config",
    title: "Config JSON Schema",
    summary: "JSON Schema validating per-user or system config.json.",
    file: "schemas/config.json",
  },
  {
    id: "managed",
    title: "Managed Config JSON Schema",
    summary: "JSON Schema validating admin-enforced managed.json (defaults and policy).",
    file: "schemas/managed.json",
  },
];

function readEntry(
  entries: readonly DocEntry[],
  id: string,
  code: string,
  label: string,
): DocContent {
  const entry = entries.find((item) => item.id === id);
  if (entry === undefined) {
    const choices = entries.map((item) => item.id).join(", ");
    throw new CliError(code, `unknown ${label} "${id}": choose among ${choices}`, "usage");
  }
  return {
    ...entry,
    content: lf(readFileSync(join(PACKAGE_ROOT, ...entry.file.split("/")), "utf8")),
  };
}

/** Lists all bundled template authoring documentation topics shipped in the package. */
export const listDocTopics = (): readonly DocEntry[] => DOC_TOPICS;

/**
 * Reads the bundled Markdown document for `topic` from `PACKAGE_ROOT`.
 * Throws `CliError` (exit 2) naming available topics when `topic` is unknown.
 */
export function readDocTopic(topic: string): DocContent {
  return readEntry(DOC_TOPICS, topic, "UNKNOWN_DOC_TOPIC", "docs topic");
}

/** Lists all bundled JSON Schemas shipped in the package. */
export const listSchemaTopics = (): readonly DocEntry[] => SCHEMA_TOPICS;

/**
 * Reads the bundled JSON Schema for `name` (defaulting to `"manifest"`) from `PACKAGE_ROOT`.
 * Throws `CliError` (exit 2) naming available schemas when `name` is unknown.
 */
export function readSchemaTopic(name = "manifest"): DocContent {
  return readEntry(SCHEMA_TOPICS, name, "UNKNOWN_SCHEMA", "schema");
}
