// The trust step init and upgrade both reach:
// tested here once; each command's own test shows only that it passes its items.
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import type { WriteFlags } from "../../core/output.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { ProjectRecord } from "../../core/schemas/record-schema.ts";
import type { TrustItem } from "./templates-trust.ts";
import { trustStep } from "./templates-trust-step.ts";

const PIN: ProjectRecord["template"] = {
  source: "npm",
  package: "acme-template",
  id: "acme",
  version: "1.2.0",
};
const ITEMS: readonly TrustItem[] = [
  { kind: "script", item: ".rulesync/skills/acme-build/run.mjs" },
  { kind: "hook", item: "stop: node check.mjs", change: "added" },
];

const stepOf = (items: readonly TrustItem[], flags: WriteFlags, policy?: ManagedPolicy) => {
  const out = recording();
  try {
    return {
      result: trustStep({ pin: PIN, items, flags, out, policy }),
      said: out.stdout(),
      refusal: null,
    };
  } catch (error) {
    return { result: null, said: out.stdout(), refusal: error };
  }
};

describe("the trust step of a template that brings code", () => {
  it("refuses --yes without --trust, naming the source and each item, and carries the list for the report", () => {
    const { refusal } = stepOf(ITEMS, { yes: true });
    expect(refusal).toMatchObject({
      code: "UNTRUSTED_TEMPLATE",
      exitCode: 1,
      report: { trust: { source: "npm:acme-template@1.2.0", items: ITEMS } },
    });
    expect(refusal).toHaveProperty(
      "message",
      expect.stringContaining(
        "npm:acme-template@1.2.0 is not an official template, and it brings code: script .rulesync/skills/acme-build/run.mjs; hook stop: node check.mjs (added)",
      ),
    );
  });

  it.each([
    ["--yes --trust", { yes: true, trust: true }],
    ["--yes --dry-run", { yes: true, dryRun: true }],
    ["--yes --diff", { yes: true, diff: true }],
    ["no --yes, which asks", {}],
  ])("shows the items and returns them under %s", (_flags, flags: WriteFlags) => {
    const { result, said, refusal } = stepOf(ITEMS, flags);
    expect(refusal).toBeNull();
    expect(result).toEqual({ trust: { source: "npm:acme-template@1.2.0", items: ITEMS } });
    expect(said).toContain(".rulesync/skills/acme-build/run.mjs");
  });
});

describe("the trust step when no code changed", () => {
  it("says nothing, refuses nothing under --yes alone, and adds nothing to the report", () => {
    expect(stepOf([], { yes: true })).toEqual({ result: {}, said: "", refusal: null });
    expect(stepOf([], { yes: true }, { allowUntrusted: false })).toEqual({
      result: {},
      said: "",
      refusal: null,
    });
  });
});

describe("the trust step under managed policy.allowUntrusted: false", () => {
  const POLICY: ManagedPolicy = { allowUntrusted: false };

  it.each([
    ["--dry-run", { dryRun: true }],
    ["--diff", { diff: true }],
    ["--yes --dry-run", { yes: true, dryRun: true }],
    ["--yes --diff", { yes: true, diff: true }],
  ])("allows %s preview to display trust items", (_label, flags: WriteFlags) => {
    const { result, said, refusal } = stepOf(ITEMS, flags, POLICY);
    expect(refusal).toBeNull();
    expect(result).toEqual({ trust: { source: "npm:acme-template@1.2.0", items: ITEMS } });
    expect(said).toContain(".rulesync/skills/acme-build/run.mjs");
  });

  it.each([
    ["--yes --trust", { yes: true, trust: true }],
    ["--yes", { yes: true }],
    ["interactive confirmation (no --yes)", {}],
  ])("refuses %s writes with POLICY_VIOLATION after displaying items", (_label, flags) => {
    const { said, refusal } = stepOf(ITEMS, flags, POLICY);
    expect(said).toContain(".rulesync/skills/acme-build/run.mjs");
    expect(refusal).toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowUntrusted: false"),
    });
  });
});
