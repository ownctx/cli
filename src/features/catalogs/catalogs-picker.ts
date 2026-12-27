// Interactive template picker (`askTemplate`) and candidate discovery shared with non-interactive
// bare `install --yes`: offers promoted configured `(default)`, verified official catalog entries
// (`<id> [official]`), community/organization catalog entries, and local `.ownctx/templates/`.
import { join } from "node:path";
import type { Output } from "../../core/output.ts";
import { type Choice, select } from "../../core/prompts.ts";
import { type Manifest, matchesScope } from "../../core/schemas/manifest-schema.ts";
import { type TargetScope } from "../../core/schemas/record-schema.ts";
import { readManifest } from "../template-render/template-render-manifest.ts";
import type { EffectiveSettings } from "../templates/templates-config.ts";
import {
  canPromoteConfiguredDefault,
  matchesConfiguredDefault,
  skippedLines,
} from "../templates/templates-list.ts";
import { scanLocalTemplates } from "../templates/templates-local.ts";
import { isSourceAllowed } from "../templates/templates-policy-source.ts";
import type { CatalogPick } from "../templates/templates-resolve.ts";
import { type CatalogsResult, readCatalogs } from "./catalogs.ts";
import { fitOf } from "./catalogs-fit.ts";

/** The answer returned by `askTemplate`, or null when no allowed candidate exists. */
export type TemplateSelection = { readonly source: string; readonly pick?: CatalogPick } | null;

/** Input to `askTemplate` and `collectTemplateCandidates`. */
export interface AskTemplateInput {
  readonly root: string;
  readonly settings: EffectiveSettings;
  readonly harnesses: readonly string[];
  readonly out: Pick<Output, "say" | "note" | "spin">;
  readonly scope?: TargetScope | undefined;
}

interface CatalogCandidate extends CatalogPick {
  readonly id: string;
  readonly label: string;
  readonly official: boolean;
  readonly installArg: string;
}

interface LocalCandidate {
  readonly id: string;
  readonly source: string;
  readonly version: string;
}

/** Allowed template candidates available from active catalogs and `.ownctx/templates/`. */
export interface TemplateCandidates {
  readonly catalogPicks: readonly CatalogCandidate[];
  readonly localChoices: readonly LocalCandidate[];
}

const CATALOG = "catalog:";

function catalogCandidates(
  read: CatalogsResult,
  scope: TargetScope | undefined,
): readonly CatalogCandidate[] {
  const official: CatalogCandidate[] = [];
  const other: CatalogCandidate[] = [];
  for (const catalog of read.catalogs) {
    for (const entry of catalog.entries) {
      if (scope !== undefined && !matchesScope(entry.scope, scope)) continue;
      const candidate: CatalogCandidate = {
        id: entry.id,
        source: entry.source,
        format: entry.format,
        catalog: catalog.location,
        official: entry.official,
        label: entry.official ? `${entry.id} [official]` : `${entry.name} (${catalog.name})`,
        installArg: entry.official ? entry.id : entry.source,
      };
      if (entry.official) official.push(candidate);
      else other.push(candidate);
    }
  }
  return [...official, ...other];
}

function choiceOf(pick: CatalogCandidate, index: number, harnesses: readonly string[]): Choice {
  const fit = fitOf(pick.format, harnesses);
  return {
    value: `${CATALOG}${String(index)}`,
    label: pick.label,
    hint: [pick.format, fit === undefined ? "" : `fits ${fit}`, `ownctx install ${pick.installArg}`]
      .filter((part) => part !== "")
      .join(" · "),
  };
}

/** Collects policy- and scope-filtered template candidates from active catalogs and `.ownctx/templates/`. */
export async function collectTemplateCandidates(
  input: AskTemplateInput,
): Promise<TemplateCandidates> {
  const { root, settings, out, scope } = input;
  const read = await out.spin("Fetching catalogs", () => readCatalogs(settings));
  for (const { location, reason } of read.unreachable)
    out.note(`the catalog ${location} ${reason}`);
  const detected = scanLocalTemplates(root);
  const skipped = skippedLines(detected.skipped);
  if (skipped.length > 0) out.say(skipped.join("\n"));

  const policy = settings.policy ?? {};
  const picks = catalogCandidates(read, scope).filter((pick) =>
    isSourceAllowed(pick.source, policy, root),
  );
  const localChoices = detected.found.filter(
    ({ source }) =>
      (scope === undefined || matchesScope(readManifest(join(root, source)).scope, scope)) &&
      isSourceAllowed(source, policy, root),
  );
  return { catalogPicks: picks, localChoices };
}

function buildTemplateChoices(input: {
  readonly root: string;
  readonly settings: EffectiveSettings;
  readonly harnesses: readonly string[];
  readonly candidates: TemplateCandidates;
}): readonly Choice[] {
  const { root, settings, harnesses, candidates } = input;
  const fallback = settings.template;
  const matchedPickIndex =
    fallback === undefined
      ? -1
      : candidates.catalogPicks.findIndex((pick) =>
          matchesConfiguredDefault(
            { name: pick.id, source: pick.source, official: pick.official },
            fallback,
          ),
        );

  const promoted: Choice[] = [];
  if (matchedPickIndex >= 0) {
    const pick = candidates.catalogPicks[matchedPickIndex]!;
    promoted.push({
      ...choiceOf(pick, matchedPickIndex, harnesses),
      label: `${pick.label} (default)`,
    });
  } else if (canPromoteConfiguredDefault(fallback, settings, root)) {
    promoted.push({ value: fallback, label: `${fallback} (default)`, hint: "" });
  }

  return [
    ...promoted,
    ...candidates.catalogPicks.flatMap((pick, index) =>
      index === matchedPickIndex ? [] : [choiceOf(pick, index, harnesses)],
    ),
    ...candidates.localChoices.map(({ id, source, version }) => ({
      value: source,
      label: id,
      hint: `${source} · ${version}`,
    })),
  ];
}

/**
 * Prompts for a template among configured default, verified official entries (`<id> [official]`),
 * community/org catalogs, and `.ownctx/templates/`. Auto-selects without prompting when exactly
 * one allowed choice exists, or returns null when none exist.
 */
export async function askTemplate(input: AskTemplateInput): Promise<TemplateSelection> {
  const candidates = await collectTemplateCandidates(input);
  const choices = buildTemplateChoices({
    root: input.root,
    settings: input.settings,
    harnesses: input.harnesses,
    candidates,
  });
  const [first] = choices;
  if (first === undefined) return null;
  const picked =
    choices.length === 1
      ? first.value
      : await select(
          "Template — the context to render (ownctx install <template>)",
          choices,
          first.value,
        );
  const found = picked.startsWith(CATALOG)
    ? candidates.catalogPicks[Number(picked.slice(CATALOG.length))]
    : undefined;
  if (found === undefined) return { source: picked };
  const pick: CatalogPick = {
    source: found.source,
    format: found.format,
    catalog: found.catalog,
  };
  return { source: pick.source, pick };
}

/** Warns when a template chosen from a catalog has a manifest naming another format than the catalog's. */
export function checkFormat(
  pick: CatalogPick,
  manifest: Manifest,
  out: Pick<Output, "warn">,
): void {
  if (manifest.format !== pick.format)
    out.warn([
      `the catalog ${pick.catalog} lists ${pick.source} as a ${pick.format} template, but its manifest names the format ${manifest.format}`,
    ]);
}
