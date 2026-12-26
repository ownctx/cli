// Resolves a template from a concrete source (`npm`, `git`, `local`), a recorded pin, or dynamic
// official shorthand (`ownctx/<id>` or bare `<id>` looked up in verified `ownctx/` entries of the
// built-in catalog before policy enforcement and template fetching).
import { CliError, type Output } from "../../core/output.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { readOfficialCatalog } from "../catalogs/catalogs.ts";
import type { UserSettings } from "./templates-config.ts";
import { fetchExplicit, type Found } from "./templates-fetch.ts";
import { fetchPinned } from "./templates-pin.ts";
import { isBareTemplateId, parseOfficialShorthand, unusable } from "./templates-source.ts";
import { type Resolved, withFetched } from "./templates-temp.ts";

/** The concrete template target to fetch: a source specifier or a recorded pin. */
export type Wanted = { readonly source: string } | { readonly pinned: TemplatePin };

/** A template chosen from a catalog: its source, catalog format, and catalog location. */
export interface CatalogPick {
  readonly source: string;
  readonly format: string;
  readonly catalog: string;
}

/** Result of resolving CLI/config specifier syntax to a concrete fetchable source. */
export interface ResolvedTemplateInput {
  readonly source: string;
  readonly pick?: CatalogPick;
}

/**
 * Resolves `given` (`ownctx/<id>`, bare `<id>`, or a concrete source) to a concrete source string
 * before policy evaluation (`checkSourceAllowed`) and template fetching:
 * - `ownctx/<id>`: strictly queries verified `ownctx/` entries of the built-in official catalog;
 *   refuses with `POLICY_VIOLATION` when `policy.officialCatalog === false`, or `UNUSABLE_SOURCE`
 *   when disabled/unreachable/missing (never falls through to npm).
 * - Bare `<id>`: checks verified `ownctx/` entries first when `officialCatalog` is enabled; fails
 *   closed with an actionable error directing unscoped npm users to `npm:<id>` when the official
 *   catalog is unreachable with no cached snapshot; falls through to unscoped npm only when the
 *   catalog was read (network or cache) and `<id>` is absent, or when `officialCatalog` is disabled.
 * - Any other concrete source passes through untouched without fetching any catalog.
 */
export async function resolveTemplateInput(
  given: string,
  settings: UserSettings,
  out: Pick<Output, "note" | "spin">,
): Promise<ResolvedTemplateInput> {
  const officialId = parseOfficialShorthand(given);
  if (officialId !== null) {
    const read = await out.spin("Fetching official catalog", () => readOfficialCatalog(settings));
    if (read.status === "disabled") {
      if (read.reason === "policy")
        throw new CliError(
          "POLICY_VIOLATION",
          `managed policy disables the built-in official catalog, so "${given}" cannot be resolved (policy.officialCatalog: false); nothing was written`,
        );
      throw unusable(
        given,
        "requires the built-in official catalog, which is disabled (enable officialCatalog or pass a concrete git, npm, or local source)",
      );
    }
    if (read.status === "unreachable")
      throw unusable(
        given,
        `could not be resolved because the official catalog ${read.location} ${read.reason}`,
      );
    if (read.warning !== undefined) out.note(read.warning);
    const entry = read.entries.find((item) => item.id === officialId);
    if (entry === undefined)
      throw unusable(given, `was not found in the official catalog ${read.location}`);
    return {
      source: entry.source,
      pick: { source: entry.source, format: entry.format, catalog: read.location },
    };
  }

  if (isBareTemplateId(given)) {
    const read = await out.spin("Fetching official catalog", () => readOfficialCatalog(settings));
    if (read.status === "disabled") return { source: given };
    if (read.status === "unreachable")
      throw unusable(
        given,
        `could not be checked against the official catalog (${read.location} ${read.reason}); if you meant an unscoped npm package, pass npm:${given}`,
      );
    if (read.warning !== undefined) out.note(read.warning);
    const entry = read.entries.find((item) => item.id === given);
    if (entry !== undefined)
      return {
        source: entry.source,
        pick: { source: entry.source, format: entry.format, catalog: read.location },
      };
  }

  return { source: given };
}

async function fetchWanted(
  root: string,
  wanted: Wanted,
  temp: () => Promise<string>,
  out: Pick<Output, "note" | "spin">,
): Promise<Found> {
  if ("pinned" in wanted) return fetchPinned(root, wanted.pinned, temp, out);
  return fetchExplicit(root, wanted.source, await temp(), out);
}

/** Fetches the concrete template `wanted` names for `root`; refuses unusable sources. */
export const resolveTemplate = (
  root: string,
  wanted: Wanted,
  out: Pick<Output, "note" | "spin">,
): Promise<Resolved> => withFetched((temp) => fetchWanted(root, wanted, temp, out));
