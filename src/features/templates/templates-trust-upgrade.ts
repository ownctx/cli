// Upgrade's trust step for a non-official template: only the code added, changed, or removed over
// the recorded pin's base (`trustBase`).
import type { Output, WriteFlags } from "../../core/output.ts";
import type { Answers, TemplatePin, TemplateRecordView } from "../../core/schemas/record-schema.ts";
import { templateManifest } from "../template-render/template-render.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { changedItems, isOfficial, type Trust } from "./templates-trust.ts";
import { trustBase } from "./templates-trust-base.ts";
import { trustLayout, trustRender } from "./templates-trust-render.ts";
import { trustStep } from "./templates-trust-step.ts";

/** Input for `upgradeTrust`. */
export interface UpgradeTrust {
  readonly root: string;
  readonly state: TemplateRecordView;
  readonly next: { readonly dir: string; readonly pin: TemplatePin };
  readonly answers: Answers;
  readonly rulesync: Rulesync | null;
}

/** Runs the trust review step for upgrade; official templates skip it. */
export async function upgradeTrust(
  upgrade: UpgradeTrust,
  flags: WriteFlags,
  out: Pick<Output, "say">,
): Promise<{ readonly trust?: Trust }> {
  const { root, state, next, answers, rulesync } = upgrade;
  if (isOfficial(next.pin)) return {};
  const layout = await trustLayout(answers, templateManifest(next.dir).format, rulesync);
  const base = await trustBase(root, state, { layout });
  const planned = trustRender(answers, next.dir, layout);
  return trustStep({ pin: next.pin, items: changedItems(base, planned), flags, out });
}
