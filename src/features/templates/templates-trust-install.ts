// Install's trust step for a non-official template: every item on first install or pin change;
// on a re-run of the recorded pin, only code added or changed over the base (`trustBase`).
import { isDeepStrictEqual } from "node:util";
import type { Output, WriteFlags } from "../../core/output.ts";
import type { Answers, TemplatePin, TemplateRecordView } from "../../core/schemas/record-schema.ts";
import { templateManifest } from "../template-render/template-render.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { changedItems, isOfficial, shownItems, type Trust } from "./templates-trust.ts";
import { trustBase } from "./templates-trust-base.ts";
import { trustLayout, trustRender } from "./templates-trust-render.ts";
import { trustStep } from "./templates-trust-step.ts";

/** Input for `installTrust`. */
export interface InstallTrustInput {
  readonly pin: TemplatePin | undefined;
  readonly answers: Answers;
  readonly templateDir: string;
  readonly root: string;
  readonly state: TemplateRecordView | null;
  readonly rulesync: Rulesync | null;
}

/** Runs the trust review step for install/re-run; official templates skip it. */
export async function installTrust(
  init: InstallTrustInput,
  flags: WriteFlags,
  out: Pick<Output, "say">,
): Promise<{ readonly trust?: Trust }> {
  const { pin, answers, templateDir, rulesync } = init;
  if (pin === undefined || isOfficial(pin)) return {};
  const { format } = templateManifest(templateDir);
  const layout = await trustLayout(answers, format, rulesync);
  const planned = trustRender(answers, templateDir, layout);
  const { state } = init;
  if (state === null || !isDeepStrictEqual(state.template, pin))
    return trustStep({ pin, items: shownItems(planned), flags, out });
  // A mode switch renders the base in the recorded mode, with that mode's layout.
  const same = state.answers.mode === answers.mode;
  const was = same ? layout : await trustLayout(state.answers, format, rulesync);
  const base = await trustBase(init.root, state, { layout: was, dir: templateDir });
  const brought = changedItems(base, planned).filter((item) => item.change !== "removed");
  return trustStep({ pin, items: brought, flags, out });
}
