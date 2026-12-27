// Lists templates on offer from built-in/declared catalogs (official `ownctx/` entries first) and
// `.ownctx/templates/`, filtered by search word, format, scope, category, author, and managed
// policy, with fit and `ownctx install` hints.
import { join } from "node:path";
import { OFFICIAL_GH_ORG } from "../../core/official.ts";
import { readAllRecords } from "../../core/record.ts";
import { matchesScope, type TemplateScope } from "../../core/schemas/manifest-schema.ts";
import { type TargetScope } from "../../core/schemas/record-schema.ts";
import { formatSection } from "../../core/text.ts";
import { type CatalogsResult, readCatalogs } from "../catalogs/catalogs.ts";
import { fitOf } from "../catalogs/catalogs-fit.ts";
import type { SkippedFile } from "../catalogs/catalogs-read.ts";
import { readManifest } from "../template-render/template-render-manifest.ts";
import type { EffectiveSettings } from "./templates-config.ts";
import { type Detected, scanLocalTemplates, TEMPLATES_FOLDER } from "./templates-local.ts";
import { isSourceAllowed } from "./templates-policy-source.ts";
import { parseOfficialShorthand } from "./templates-source.ts";

/** A catalog or source that could not be read: its location and why. */
export interface Unreachable {
  readonly location: string;
  readonly reason: string;
}

/** How a list names `.ownctx/templates/` folders without a valid manifest. */
export const skippedLines = (skipped: Detected["skipped"]): string[] =>
  formatSection(
    `Skipped in ${TEMPLATES_FOLDER}/ (no valid manifest):`,
    skipped.map(({ id, reason }) => `${id} — ${reason}`),
  );

/** How a list names a catalog's files that are no valid entry. */
export const catalogSkippedLines = (location: string, skipped: readonly SkippedFile[]): string[] =>
  formatSection(
    `Skipped in the catalog ${location} (no valid entry):`,
    skipped.map(({ file, reason }) => `${file} — ${reason}`),
  );

/** A template row returned by `listTemplates` and emitted by `ownctx templates --json`. */
export interface ListedTemplate {
  readonly name: string;
  readonly official: boolean;
  readonly format: string;
  readonly scope: TemplateScope;
  readonly catalog: string;
  readonly categories: readonly string[];
  readonly fit: string | null;
  readonly source: string;
  readonly version: string | null;
  readonly description: string;
}

/** Filters narrowing `listTemplates`: word, format, scope, category, author. */
export interface ListFilters {
  readonly word?: string | undefined;
  readonly format?: string | undefined;
  readonly scope?: TargetScope | undefined;
  readonly category?: string | undefined;
  readonly author?: string | undefined;
}

/** Where the templates come from: settings naming catalogs, installed harnesses, refresh flag. */
export interface ListSources {
  readonly settings: EffectiveSettings;
  readonly harnesses: readonly string[];
  readonly refresh: boolean;
}

/** Formats the exact CLI install command for `template` (including `--scope user` when targeting user scope). */
export const installCommand = (template: string, scope?: TargetScope): string =>
  scope === "user" ? `ownctx install --scope user ${template}` : `ownctx install ${template}`;

/** Aggregates deduplicated harnesses recorded across committed and local templates in `root`. */
export function installedHarnesses(
  root: string,
  version: string,
  onWarn?: (message: string) => void,
): readonly string[] {
  const records = readAllRecords(root, version, onWarn === undefined ? {} : { onWarn });
  return [...new Set(records.templates.flatMap((entry) => entry.record.harnesses ?? []))];
}

const keeps = ({ word, format, scope, category, author }: ListFilters) => {
  const needle = word?.toLowerCase();
  return (listed: ListedTemplate): boolean =>
    (needle === undefined ||
      listed.name.toLowerCase().includes(needle) ||
      listed.description.toLowerCase().includes(needle)) &&
    (format === undefined || listed.format === format) &&
    (scope === undefined || matchesScope(listed.scope, scope)) &&
    (category === undefined || listed.categories.includes(category)) &&
    (author === undefined ||
      listed.name.startsWith(`${author}/`) ||
      (listed.official && author === OFFICIAL_GH_ORG));
};

type Fit = (format: string) => string | null;

function catalogRows(
  read: CatalogsResult,
  fit: Fit,
): {
  readonly official: ListedTemplate[];
  readonly other: ListedTemplate[];
} {
  const official: ListedTemplate[] = [];
  const other: ListedTemplate[] = [];
  for (const catalog of read.catalogs) {
    for (const entry of catalog.entries) {
      const row: ListedTemplate = {
        name: entry.official ? entry.id : entry.name,
        official: entry.official,
        format: entry.format,
        scope: entry.scope,
        catalog: catalog.name,
        categories: entry.categories,
        fit: fit(entry.format),
        source: entry.source,
        version: null,
        description: entry.description,
      };
      if (entry.official) official.push(row);
      else other.push(row);
    }
  }
  return { official, other };
}

const localRows = (root: string, detected: Detected, fit: Fit): ListedTemplate[] =>
  detected.found.map(({ id, source, version }) => {
    const { format, scope } = readManifest(join(root, source));
    return {
      name: id,
      official: false,
      format,
      scope,
      catalog: TEMPLATES_FOLDER,
      categories: [],
      fit: fit(format),
      source,
      version,
      description: "",
    };
  });

/** Returns whether `item` matches the configured default template specifier `fallback`. */
export function matchesConfiguredDefault(
  item: { readonly name: string; readonly source: string; readonly official: boolean },
  fallback: string,
): boolean {
  if (item.source === fallback) return true;
  if (!item.official) return false;
  return item.name === fallback || parseOfficialShorthand(fallback) === item.name;
}

/**
 * Returns whether an unlisted configured default `fallback` may be promoted as a standalone choice
 * (non-shorthand and allowed by `settings.policy` relative to `root`).
 */
export function canPromoteConfiguredDefault(
  fallback: string | undefined,
  settings: EffectiveSettings,
  root: string,
): fallback is string {
  return (
    fallback !== undefined &&
    parseOfficialShorthand(fallback) === null &&
    isSourceAllowed(fallback, settings.policy ?? {}, root)
  );
}

function orderWithDefault(input: {
  readonly root: string;
  readonly settings: EffectiveSettings;
  readonly officialRows: readonly ListedTemplate[];
  readonly otherCatalogRows: readonly ListedTemplate[];
  readonly local: readonly ListedTemplate[];
}): readonly ListedTemplate[] {
  const { root, settings, officialRows, otherCatalogRows, local } = input;
  const fallback = settings.template;
  const combined = [...officialRows, ...otherCatalogRows, ...local];
  if (fallback === undefined) return combined;

  const matchedIndex = combined.findIndex((row) => matchesConfiguredDefault(row, fallback));
  if (matchedIndex >= 0) {
    const matched = combined[matchedIndex]!;
    return [matched, ...combined.filter((_, index) => index !== matchedIndex)];
  }

  if (!canPromoteConfiguredDefault(fallback, settings, root)) return combined;
  const defaultRow: ListedTemplate = {
    name: fallback,
    official: false,
    format: "-",
    scope: "both",
    catalog: "default",
    categories: [],
    fit: null,
    source: fallback,
    version: null,
    description: "configured default template",
  };
  return [defaultRow, ...combined];
}

/**
 * Lists templates matching `filters`: promoted configured default first, then verified official
 * catalog entries, community/declared catalog entries, and local `.ownctx/templates/`.
 */
export async function listTemplates(
  root: string,
  filters: ListFilters,
  { settings, harnesses, refresh }: ListSources,
): Promise<{
  readonly templates: ListedTemplate[];
  readonly skipped: Detected["skipped"];
  readonly catalogSkipped: readonly {
    readonly location: string;
    readonly skipped: readonly SkippedFile[];
  }[];
  readonly catalogUnreachable: Unreachable[];
}> {
  const policy = settings.policy ?? {};
  const fit: Fit = (format) => fitOf(format, harnesses) ?? null;
  const detected = scanLocalTemplates(root);
  const read = await readCatalogs(settings, { refresh });
  const { official, other } = catalogRows(read, fit);
  const officialRows = official.filter((row) => isSourceAllowed(row.source, policy, root));
  const otherCatalogRows = other.filter((row) => isSourceAllowed(row.source, policy, root));
  const local = localRows(root, detected, fit).filter((row) =>
    isSourceAllowed(row.source, policy, root),
  );
  const ordered = orderWithDefault({ root, settings, officialRows, otherCatalogRows, local });

  return {
    templates: ordered.filter(keeps(filters)),
    skipped: detected.skipped,
    catalogSkipped: read.catalogs
      .filter(({ skipped }) => skipped.length > 0)
      .map(({ location, skipped }) => ({ location, skipped })),
    catalogUnreachable: read.unreachable.map(({ location, reason }) => ({ location, reason })),
  };
}
