// What upgrade renders next with: the
// rulesync ownctx runs for itself, its tools checked against it, and the render of the answers,
// generated in mode native with the rulesync it is given.
import { generateNativeNext } from "../rulesync/rulesync-install-native.ts";
import { render, templateManifest } from "../template-render/template-render.ts";
import { engineFor, usesRulesync } from "../../engines/engines.ts";
import { templateSources } from "../rulesync/rulesync-render-sources.ts";
import { type Rulesync, ensureRulesync } from "../rulesync/rulesync-install.ts";
import { checkRecordedHarnesses } from "../rulesync/rulesync-install-targets.ts";
import type { WriteFlags } from "../../core/output.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type Answers,
  type TemplateRecordView,
  recordedChannel,
} from "../../core/schemas/record-schema.ts";

interface GeneratedFile {
  readonly path: string;
  readonly content: string;
  readonly id?: string | undefined;
  readonly module?: string | undefined;
}

// The rulesync a conversion runs, which the command found once the answers were known.
function requireRulesync(rulesync: Rulesync | null): Rulesync {
  if (rulesync === null) throw new Error("a conversion through rulesync, with no rulesync found");
  return rulesync;
}

/**
 * The render of `answers` from the template in `templateDir`: the `.rulesync/`
 * sources with their template id and module in mode rulesync, in mode native the harness's files;
 * and in mode native what rulesync warns of for a kind the harness does not take, which only the
 * preview shows. A template in a harness's own format converts through `rulesync` where the
 * answers leave its harness.
 */
export async function renderNextFiles(
  answers: Answers,
  rulesync: Rulesync | null,
  context: {
    readonly templateDir: string;
    readonly importTarget?: string | undefined;
    readonly scope?: TargetScope | undefined;
  },
): Promise<{
  readonly doc: { readonly files: readonly GeneratedFile[] };
  readonly warnings: readonly string[];
  /** Mode native's hooks file, as rulesync's plan names it; null where it wrote none. */
  readonly hooks: string | null;
}> {
  const { templateDir, importTarget, scope } = context;
  const scopeOption = scope === undefined ? {} : { scope };
  const options = {
    templateDir,
    ...scopeOption,
    ...(importTarget === undefined ? {} : { importTarget }),
  };
  const { format } = templateManifest(templateDir);
  const engine = engineFor(format);
  // A template in a harness's own format renders that harness's files itself, with no rulesync.
  if (!usesRulesync(format, answers)) {
    const files = render({ answers, templateDir, ...scopeOption });
    return { doc: { files }, warnings: [], hooks: null };
  }
  if (answers.mode !== "native" || rulesync === null) {
    // Another one converts through rulesync's import.
    const files = engine.runsRulesync
      ? render({ answers, templateDir, ...scopeOption })
      : await templateSources(answers, requireRulesync(rulesync), options);
    return { doc: { files }, warnings: [], hooks: null };
  }
  const { files, warnings, hooks } = await generateNativeNext(answers, rulesync, options);
  return { doc: { files }, warnings, hooks };
}

/**
 * The installed rulesync an upgrade runs, offered for install on a terminal under `flags`, its
 * harnesses checked against it; the upgrade records its version. None for a template in a harness's
 * own `format` rendered as that harness's files: null; one where the recorded answers convert it.
 */
export async function resolveRulesyncForUpgrade(
  root: string,
  state: TemplateRecordView,
  context: {
    readonly format: string;
    readonly range?: string | undefined;
    readonly version?: string | undefined;
    readonly flags?: WriteFlags;
    readonly onWarn?: (message: string) => void;
  },
): Promise<Rulesync | null> {
  const { flags, onWarn, range, version } = context;
  if (!usesRulesync(context.format, state.answers)) return null;
  const channel = recordedChannel(state.answers);
  const resolved = await ensureRulesync(root, {
    ...(flags === undefined ? {} : { flags }),
    ...(onWarn === undefined ? {} : { onWarn }),
    ...(range === undefined ? {} : { range }),
    ...(version === undefined ? {} : { version }),
    channel,
  });
  checkRecordedHarnesses(state);
  return resolved;
}
