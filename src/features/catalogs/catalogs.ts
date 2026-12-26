// Reads built-in (role-isolated official/community) and declared Git catalogs in parallel with
// 24-hour snapshot caching (`catalogs-cache.ts`), enforcing `isOfficialSource` verification on
// built-in `ownctx/` entries and skipping built-in fetches when both roles are disabled.
import {
  BUILTIN_CATALOG,
  isOfficialSource,
  OFFICIAL_GH_ORG,
  OFFICIAL_NPM_SCOPE,
} from "../../core/official.ts";
import { CATALOG_ENTRIES_DIR } from "../../core/schemas/catalog-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import type { EffectiveSettings } from "../templates/templates-config.ts";
import { isCatalogBlocked, normalizeGitIdentity } from "../templates/templates-policy-source.ts";
import { parseSource } from "../templates/templates-source.ts";
import { type CatalogSnapshot, readSnapshot, writeSnapshot } from "./catalogs-cache.ts";
import { CatalogFetchError, fetchCatalog } from "./catalogs-fetch.ts";
import type { CatalogEntry, SkippedFile } from "./catalogs-read.ts";

interface ReadCatalogEntry extends CatalogEntry {
  readonly official: boolean;
}

interface Catalog {
  readonly location: string;
  readonly name: string;
  readonly declared: boolean;
  readonly entries: readonly ReadCatalogEntry[];
  readonly skipped: readonly SkippedFile[];
}

interface UnreachableCatalog {
  readonly location: string;
  readonly reason: string;
  readonly declared: boolean;
  readonly kept: boolean;
}

/** What the catalogs hold, and those that could not be fetched. */
export interface CatalogsResult {
  readonly catalogs: readonly Catalog[];
  readonly unreachable: readonly UnreachableCatalog[];
}

/** Result of reading the built-in official catalog slot for dynamic `ownctx/<id>` or `<id>` resolution. */
export type OfficialCatalogRead =
  | { readonly status: "disabled"; readonly reason: "policy" | "disabled" }
  | {
      readonly status: "ready";
      readonly location: string;
      readonly entries: readonly ReadCatalogEntry[];
      readonly warning?: string | undefined;
    }
  | { readonly status: "unreachable"; readonly location: string; readonly reason: string };

/** The settings that name the catalogs and policy constraints on catalog URLs. */
export type CatalogSettings = Pick<
  EffectiveSettings,
  | "catalogs"
  | "official"
  | "officialCatalog"
  | "community"
  | "communityCatalog"
  | "policy"
  | "policyCatalogs"
>;

interface CatalogPlan {
  readonly given: string;
  readonly declared: boolean;
  readonly includeOfficial: boolean;
  readonly includeCommunity: boolean;
  readonly isBuiltin: boolean;
}

const DAY = 24 * 3_600_000;
const BUILTIN_IDENTITY = normalizeGitIdentity(BUILTIN_CATALOG, false);

const fresh = (snapshot: CatalogSnapshot, now: number): boolean =>
  now - Math.max(Date.parse(snapshot.fetchedAt), Date.parse(snapshot.attemptedAt)) < DAY;

function reasonOf(error: unknown): string {
  if (error instanceof CatalogFetchError || error instanceof DataError) return error.message;
  throw error;
}

function applyRoleFilter(snapshot: CatalogSnapshot, plan: CatalogPlan): Catalog {
  if (!plan.isBuiltin) {
    return {
      location: snapshot.location,
      name: snapshot.name,
      declared: plan.declared,
      entries: snapshot.entries.map((entry) => ({ ...entry, official: false })),
      skipped: snapshot.skipped,
    };
  }
  const entries: ReadCatalogEntry[] = [];
  const skipped: SkippedFile[] = [...snapshot.skipped];
  for (const entry of snapshot.entries) {
    if (entry.namespace === OFFICIAL_GH_ORG) {
      if (!plan.includeOfficial) continue;
      if (!isOfficialSource(entry.source)) {
        skipped.push({
          file: `${CATALOG_ENTRIES_DIR}/${entry.namespace}/${entry.format}/${entry.id}.json`,
          reason: `official namespace entry source "${entry.source}" must originate from gh:${OFFICIAL_GH_ORG}/* or ${OFFICIAL_NPM_SCOPE}/*`,
        });
        continue;
      }
      entries.push({ ...entry, official: true });
    } else if (plan.includeCommunity) {
      entries.push({ ...entry, official: false });
    }
  }
  return {
    location: snapshot.location,
    name: snapshot.name,
    declared: plan.declared,
    entries,
    skipped,
  };
}

type RawOutcome =
  | { readonly snapshot: CatalogSnapshot; readonly unreachable?: UnreachableCatalog }
  | { readonly unreachable: UnreachableCatalog };

async function readSnapshotOf(
  given: string,
  declared: boolean,
  refresh: boolean,
): Promise<RawOutcome> {
  const source = parseSource(given);
  if (source.kind !== "git") throw new Error(`${given}: a catalog is a git repository`);
  const { location } = source;
  const ref = source.ref ?? null;
  const last = readSnapshot(location, ref);
  const now = Date.now();
  if (last !== null && !refresh && fresh(last, now)) return { snapshot: last };
  const at = new Date(now).toISOString();
  try {
    const { name, entries, skipped, commit } = await fetchCatalog(given, source);
    const snapshot = {
      location,
      ref,
      commit,
      fetchedAt: at,
      attemptedAt: at,
      name,
      entries,
      skipped,
    };
    writeSnapshot(snapshot);
    return { snapshot };
  } catch (error) {
    const why = `could not be fetched: ${reasonOf(error)}`;
    if (last === null)
      return {
        unreachable: { location, reason: `${why}; no copy on this machine`, declared, kept: false },
      };
    writeSnapshot({ ...last, attemptedAt: at });
    const reason = `${why}; its copy of ${last.fetchedAt.slice(0, 10)} is listed`;
    return {
      snapshot: last,
      unreachable: { location, reason, declared, kept: true },
    };
  }
}

function planKeyOf(given: string): string {
  const source = parseSource(given);
  const ref = source.kind === "git" ? (source.ref ?? "") : "";
  return `${normalizeGitIdentity(given, false)}#${ref}`;
}

interface BuiltinSlotState {
  readonly rawOfficial: string;
  readonly rawCommunity: string;
  readonly officialActive: boolean;
  readonly communityActive: boolean;
  readonly officialBlockedByPolicy: boolean;
  readonly communityBlockedByPolicy: boolean;
}

function builtinStateOf(settings: CatalogSettings): BuiltinSlotState {
  const policy = settings.policy ?? {};
  const policyCatalogs = settings.policyCatalogs ?? policy.catalogs ?? [];
  const officialBlockedByPolicy = policy.officialCatalog === false;
  const communityBlockedByPolicy = policy.communityCatalog === false;
  const rawOfficial = settings.official ?? "";
  const rawCommunity = settings.community;
  const officialActive =
    !officialBlockedByPolicy &&
    settings.officialCatalog !== false &&
    rawOfficial !== "" &&
    !isCatalogBlocked(rawOfficial, policy, policyCatalogs);
  const communityActive =
    !communityBlockedByPolicy &&
    settings.communityCatalog !== false &&
    rawCommunity !== "" &&
    !isCatalogBlocked(rawCommunity, policy, policyCatalogs);
  return {
    rawOfficial,
    rawCommunity,
    officialActive,
    communityActive,
    officialBlockedByPolicy,
    communityBlockedByPolicy,
  };
}

function addBuiltinPlans(plans: Map<string, CatalogPlan>, state: BuiltinSlotState): void {
  if (state.officialActive) {
    const sameUrl = state.communityActive && state.rawOfficial === state.rawCommunity;
    plans.set(planKeyOf(state.rawOfficial), {
      given: state.rawOfficial,
      declared: false,
      includeOfficial: true,
      includeCommunity: sameUrl,
      isBuiltin: true,
    });
  }
  if (state.communityActive && (!state.officialActive || state.rawOfficial !== state.rawCommunity))
    plans.set(planKeyOf(state.rawCommunity), {
      given: state.rawCommunity,
      declared: false,
      includeOfficial: false,
      includeCommunity: true,
      isBuiltin: true,
    });
}

function isBuiltinDeclared(id: string, state: BuiltinSlotState): boolean {
  if (id === BUILTIN_IDENTITY) return true;
  if (state.rawOfficial !== "" && id === normalizeGitIdentity(state.rawOfficial, false))
    return true;
  return (
    state.communityBlockedByPolicy &&
    state.rawCommunity !== "" &&
    id === normalizeGitIdentity(state.rawCommunity, false)
  );
}

function mergeDeclaredPlan(
  plans: Map<string, CatalogPlan>,
  given: string,
  state: BuiltinSlotState,
): void {
  const id = normalizeGitIdentity(given, false);
  const key = planKeyOf(given);
  const existing = plans.get(key);

  if (isBuiltinDeclared(id, state)) {
    const officialAllowed =
      existing?.includeOfficial ?? (state.officialActive || id === BUILTIN_IDENTITY);
    const includeOfficial = !state.officialBlockedByPolicy && officialAllowed;
    const includeCommunity = !state.communityBlockedByPolicy;
    if (!includeOfficial && !includeCommunity) {
      plans.delete(key);
      return;
    }
    plans.set(key, {
      given: existing?.given ?? given,
      declared: existing === undefined,
      includeOfficial,
      includeCommunity,
      isBuiltin: true,
    });
    return;
  }

  plans.set(key, {
    given,
    declared: true,
    includeOfficial: false,
    includeCommunity: true,
    isBuiltin: false,
  });
}

function buildCatalogPlans(settings: CatalogSettings): readonly CatalogPlan[] {
  const policy = settings.policy ?? {};
  const policyCatalogs = settings.policyCatalogs ?? policy.catalogs ?? [];
  const policySet = new Set(policyCatalogs);
  const state = builtinStateOf(settings);
  const plans = new Map<string, CatalogPlan>();
  addBuiltinPlans(plans, state);

  const allDeclared = [...settings.catalogs, ...policyCatalogs].filter(
    (given, index, list) => list.indexOf(given) === index,
  );
  const own = allDeclared.filter(
    (given) => policySet.has(given) || !isCatalogBlocked(given, policy, policyCatalogs),
  );
  for (const given of own) mergeDeclaredPlan(plans, given, state);
  return [...plans.values()];
}

/**
 * Reads all active built-in and declared catalogs in `settings`, using cached snapshots under 24h
 * unless `refresh` is set. Skips built-in Git fetches completely when both roles are disabled.
 */
export async function readCatalogs(
  settings: CatalogSettings,
  { refresh = false }: { readonly refresh?: boolean } = {},
): Promise<CatalogsResult> {
  const plans = buildCatalogPlans(settings);
  const outcomes = await Promise.all(
    plans.map(async (plan) => ({
      plan,
      outcome: await readSnapshotOf(plan.given, plan.declared, refresh),
    })),
  );
  return {
    catalogs: outcomes.flatMap(({ plan, outcome }) =>
      "snapshot" in outcome ? [applyRoleFilter(outcome.snapshot, plan)] : [],
    ),
    unreachable: outcomes.flatMap(({ outcome }) =>
      outcome.unreachable === undefined ? [] : [outcome.unreachable],
    ),
  };
}

/**
 * Reads only the built-in official catalog slot (`ownctx/` verified entries) for dynamic
 * `ownctx/<id>` and bare `<id>` resolution without fetching community or declared catalogs.
 */
export async function readOfficialCatalog(
  settings: CatalogSettings,
  { refresh = false }: { readonly refresh?: boolean } = {},
): Promise<OfficialCatalogRead> {
  const policy = settings.policy ?? {};
  const policyCatalogs = settings.policyCatalogs ?? policy.catalogs ?? [];
  if (policy.officialCatalog === false) return { status: "disabled", reason: "policy" };
  const rawOfficial = settings.official ?? "";
  if (settings.officialCatalog === false || rawOfficial === "")
    return { status: "disabled", reason: "disabled" };
  if (isCatalogBlocked(rawOfficial, policy, policyCatalogs))
    return { status: "disabled", reason: "policy" };

  const outcome = await readSnapshotOf(rawOfficial, false, refresh);
  if (!("snapshot" in outcome))
    return {
      status: "unreachable",
      location: outcome.unreachable.location,
      reason: outcome.unreachable.reason,
    };

  const filtered = applyRoleFilter(outcome.snapshot, {
    given: rawOfficial,
    declared: false,
    includeOfficial: true,
    includeCommunity: false,
    isBuiltin: true,
  });
  return {
    status: "ready",
    location: filtered.location,
    entries: filtered.entries,
    ...(outcome.unreachable === undefined
      ? {}
      : { warning: `the catalog ${outcome.unreachable.location} ${outcome.unreachable.reason}` }),
  };
}
