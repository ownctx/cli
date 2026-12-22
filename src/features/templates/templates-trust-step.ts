// The trust step of install and upgrade: non-official templates show the code they bring before
// writing (`templates-trust.ts`), enforce `managed.json` `policy.allowUntrusted: false` on writes,
// and refuse `--yes` without `--trust`.
import { CliError, type Output, previewOnly, type WriteFlags } from "../../core/output.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { ProjectRecord } from "../../core/schemas/record-schema.ts";
import { userSettings } from "./templates-config.ts";
import { pinName } from "./templates-pin.ts";
import { checkPolicyUntrusted } from "./templates-policy.ts";
import { type Trust, type TrustItem, trustText } from "./templates-trust.ts";

const UNTRUSTED = "UNTRUSTED_TEMPLATE";

class UntrustedTemplate extends CliError {
  readonly report: { readonly trust: Trust };

  constructor(trust: Trust) {
    const listed = trust.items
      .map(
        ({ kind, item, change }) => `${kind} ${item}${change === undefined ? "" : ` (${change})`}`,
      )
      .join("; ");
    super(
      UNTRUSTED,
      `${trust.source} is not an official template, and it brings code: ${listed}; review it, then pass --trust beside --yes, or run without --yes to be asked; nothing was written`,
    );
    this.report = { trust };
  }
}

/** Input to `trustStep`. */
export interface TrustStepInput {
  readonly pin: ProjectRecord["template"];
  readonly items: readonly TrustItem[];
  readonly flags: WriteFlags;
  readonly out: Pick<Output, "say">;
  readonly policy?: ManagedPolicy | undefined;
}

/**
 * Displays trust items for a non-official template, enforces `policy.allowUntrusted: false` on
 * writes, and refuses `--yes` without `--trust`; returns report data when items exist.
 */
export function trustStep(input: TrustStepInput): { readonly trust?: Trust } {
  const { pin, items, flags, out, policy } = input;
  if (items.length === 0) return {};
  const trust = { source: pinName(pin), items };
  out.say(trustText(trust));
  if (!previewOnly(flags)) {
    const activePolicy = policy ?? userSettings().policy;
    checkPolicyUntrusted(true, activePolicy, trust.source);
    if (flags.yes === true && flags.trust !== true) throw new UntrustedTemplate(trust);
  }
  return { trust };
}
