// `ownctx render <source> --out <dir>`: renders a template in its own format into an empty
// folder using default answers plus CLI overrides, with no rulesync run, record, or base.
import { resolve } from "node:path";
import type { Output } from "../../core/output.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import { engineFor } from "../../engines/engines.ts";
import { resolveAnswers } from "../install/install-answers.ts";
import { render } from "../template-render/template-render.ts";
import { projectName } from "../template-render/template-render-provided.ts";
import { type EffectiveSettings, loadSettings } from "../templates/templates-config.ts";
import {
  checkPolicyHarnesses,
  checkPolicyScope,
  checkPolicyUntrusted,
  checkSourceAllowed,
} from "../templates/templates-policy.ts";
import { resolveTemplate, resolveTemplateInput } from "../templates/templates-resolve.ts";
import { isBareTemplateId, parseOfficialShorthand } from "../templates/templates-source.ts";
import { isOfficial, trustItems } from "../templates/templates-trust.ts";
import { checkEmpty, writeInside } from "./render-folder.ts";

/** The answers `render` takes: each undefined where install's default holds. */
export interface RenderFlags {
  readonly out: string;
  readonly scope?: TargetScope | undefined;
  readonly harness?: readonly string[] | undefined;
  readonly modules?: readonly string[] | undefined;
  readonly var?: Readonly<Record<string, string>> | undefined;
}

/** Options for rendering a template into an empty folder. */
export interface RenderOptions {
  readonly root: string;
  readonly source: string;
  readonly flags: RenderFlags;
  readonly out: Pick<Output, "note" | "spin">;
  readonly settings?: EffectiveSettings | undefined;
}

/**
 * Renders the template `options.source` into `options.flags.out` and returns the paths written,
 * relative to it; refuses a folder that holds a file before it fetches anything.
 */
export async function renderTemplate(options: RenderOptions): Promise<string[]> {
  const { root, source, flags, out, settings } = options;
  const activeSettings = settings ?? loadSettings();
  const policy = activeSettings.policy ?? {};
  const defaults = activeSettings.defaults ?? {};
  if (flags.scope !== undefined) checkPolicyScope(flags.scope, policy);
  if (flags.harness !== undefined && flags.harness.length > 0)
    checkPolicyHarnesses(flags.harness, policy);
  const isDynamicOfficial = parseOfficialShorthand(source) !== null || isBareTemplateId(source);
  if (!isDynamicOfficial) checkSourceAllowed(source, policy, root);
  const dir = resolve(root, flags.out);
  await checkEmpty(dir);
  const resolvedInput = await resolveTemplateInput(source, activeSettings, out);
  checkSourceAllowed(resolvedInput.source, policy, root);
  await using template = await resolveTemplate(root, { source: resolvedInput.source }, out);
  const { manifest } = template;
  const engine = engineFor(manifest.format);
  const scope: TargetScope = flags.scope ?? (manifest.scope === "user" ? "user" : "project");
  checkPolicyScope(scope, policy);
  const answers = resolveAnswers(
    { harnesses: flags.harness, modules: flags.modules, variables: flags.var },
    {
      recorded: undefined,
      report: { harnesses: [], manifests: scope === "user" ? [] : ["package.json"] },
      manifest,
      detected: {},
      folderName: projectName(root),
      scope,
      defaults,
      policy,
    },
  );
  const files = render({
    answers,
    scope,
    ...(engine.layout === null ? {} : { layout: engine.layout }),
    templateDir: template.dir,
  });
  if (!isOfficial(template.pin) && policy.allowUntrusted === false) {
    const items = trustItems(files, engine);
    checkPolicyUntrusted(items.length > 0, policy, source);
  }
  await writeInside(dir, files);
  return files.map((file) => file.path);
}
