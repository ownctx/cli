// Resolves the upgrade target template: latest compatible npm version within the recorded major
// (or `--to <version>|latest`), git ref HEAD, or current local folder; returns an incompatibility
// report when an npm target's `ownctx` range excludes this CLI version.
import { major, maxSatisfying } from "semver";
import { isOfficialPin } from "../../core/official.ts";
import { CliError, type Output } from "../../core/output.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { npxSpec } from "../template-render/template-render-manifest.ts";
import { fetchExplicit, rangeOf } from "../templates/templates-fetch.ts";
import { NpmError, OFFICIAL_NPM_LIMITS, versionsOf } from "../templates/templates-npm.ts";
import { folderSource } from "../templates/templates-pin.ts";
import { type ResolvedTemplate, withFetched } from "../templates/templates-temp.ts";

type Pin = TemplatePin;

interface Versions {
  readonly recorded: string;
  readonly target: string;
  readonly latest: string | null;
}

type UpgradeTarget =
  | { readonly template: ResolvedTemplate; readonly versions: Versions }
  | {
      readonly template: null;
      readonly versions: Versions & { readonly ownctx: string; readonly command: string };
      readonly refusal: Error;
    };

const nothing = "nothing was written";

async function headOf(
  root: string,
  pin: Extract<Pin, { source: "git" | "local" }>,
  out: Pick<Output, "spin">,
  to?: string,
) {
  if (to !== undefined) {
    const follows = pin.source === "git" ? "its ref's head commit" : "its folder's current files";
    throw new CliError(
      "TO_UNSUPPORTED",
      `the template source ${pin.source === "git" ? pin.location : pin.path} is a ${pin.source} template, which upgrade moves to ${follows}: --to takes an npm template's version; drop it; ${nothing}`,
    );
  }
  const source = pin.source === "git" ? `${pin.location}#${pin.ref}` : folderSource(pin.path);
  const template = await withFetched(async (temp) =>
    fetchExplicit(root, source, await temp(), out),
  );
  return {
    template,
    versions: { recorded: pin.version, target: template.manifest.version, latest: null },
  };
}

function chosen(name: string, versions: readonly string[], recorded: string, to?: string) {
  const latest = maxSatisfying(versions, "*");
  if (to === "latest" && latest !== null) return { target: latest, latest };
  if (to !== undefined && !versions.includes(to))
    throw new CliError(
      "UNKNOWN_VERSION",
      `npm:${name} publishes no version ${to}: pass one npm view ${name} versions lists, or --to latest; ${nothing}`,
    );
  const range = `${String(major(recorded))}.x`;
  const target = to ?? maxSatisfying(versions, range);
  if (target === null)
    throw new CliError(
      "NO_VERSION_IN_MAJOR",
      `npm:${name} lists no version ${range} (it lists ${versions.join(", ")}): pass --to with one of them to cross to another major; ${nothing}`,
    );
  return { target, latest };
}

async function npmTarget(options: {
  readonly root: string;
  readonly name: string;
  readonly versions: Versions;
  readonly out: Pick<Output, "spin">;
  readonly to?: string | undefined;
}) {
  const { root, name, versions, out, to } = options;
  try {
    const template = await withFetched(async (temp) =>
      fetchExplicit(root, `npm:${name}@${versions.target}`, await temp(), out),
    );
    return { template, versions };
  } catch (error) {
    const ownctx = rangeOf(error);
    if (ownctx === undefined || !(error instanceof Error)) throw error;
    const command = `npx ${npxSpec(ownctx)} upgrade${to === undefined ? "" : ` --to ${to}`}`;
    return { template: null, versions: { ...versions, ownctx, command }, refusal: error };
  }
}

/**
 * Resolves the upgrade target for `pin` from `root` (`to` optional for npm pins); reports newer
 * majors via `out.note`.
 */
export async function upgradeTarget(
  root: string,
  pin: Pin,
  to: string | undefined,
  out: Pick<Output, "note" | "spin">,
): Promise<UpgradeTarget> {
  if (pin.source === "git" || pin.source === "local") return headOf(root, pin, out, to);
  const name = pin.package;
  const official = isOfficialPin(pin);
  let versions: string[];
  try {
    versions = await versionsOf(root, name, official ? OFFICIAL_NPM_LIMITS : undefined);
  } catch (error) {
    if (!(error instanceof NpmError)) throw error;
    throw new CliError(
      "VERSION_LOOKUP",
      `the template source npm:${name} could not list its versions (${error.message}), so whether an update exists is unknown; ${nothing}`,
    );
  }
  const { target, latest } = chosen(name, versions, pin.version, to);
  if (latest !== null && major(latest) > major(target))
    out.note(
      `the template ${name} ${latest} exists, a new major: upgrade --to ${latest}, or --to latest, crosses to it`,
    );
  return npmTarget({ root, name, versions: { recorded: pin.version, target, latest }, out, to });
}
