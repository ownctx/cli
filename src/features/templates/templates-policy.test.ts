// Unit tests for `templates-policy.ts` and `templates-policy-source.ts`: origin-based keywords,
// GitHub/POSIX canonicalization, segment boundaries, catalog blocking, `pinToSource`,
// `POLICY_VIOLATION` guards, choice filters, and retroactive `POLICY_DRIFT`.
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import type { AllRecords } from "../../core/schemas/record-schema.ts";
import {
  checkPolicyGenerated,
  checkPolicyHarnesses,
  checkPolicyMode,
  checkPolicyNoMetadata,
  checkPolicyPersistence,
  checkPolicyRulesyncInstall,
  checkPolicyScope,
  checkPolicyUntrusted,
  checkSourceAllowed,
  evaluateInstalledPolicyCompliance,
  filterAllowedChannels,
  filterAllowedGenerated,
  filterAllowedHarnesses,
  filterAllowedModes,
  pinToSource,
} from "./templates-policy.ts";
import {
  isCatalogBlocked,
  isSourceAllowed,
  matchSourcePattern,
} from "./templates-policy-source.ts";

describe("matchSourcePattern and canonical source matching", () => {
  it("matches official by source origin (@ownctx/* and gh:ownctx/*) and local keyword, never bundled or ownctx-evil", () => {
    expect(matchSourcePattern("@ownctx/template-spec-driven@^1.0.0", "official")).toBe(true);
    expect(matchSourcePattern("@ownctx/spec-driven", "official")).toBe(true);
    expect(
      matchSourcePattern("gh:ownctx/catalog/official/rulesync/spec-driven#main", "official"),
    ).toBe(true);
    expect(
      matchSourcePattern(
        "https://github.com/ownctx/catalog/official/rulesync/spec-driven",
        "official",
      ),
    ).toBe(true);
    expect(matchSourcePattern("git@github.com:OWNCTX/catalog.git", "official")).toBe(true);

    expect(
      matchSourcePattern("gh:ownctx-evil/catalog/official/rulesync/spec-driven", "official"),
    ).toBe(false);
    expect(matchSourcePattern("https://github.com/ownctx-evil/kit.git", "official")).toBe(false);
    expect(matchSourcePattern("@ownctx-evil/kit", "official")).toBe(false);
    expect(matchSourcePattern("@acme/template-kit", "official")).toBe(false);
    expect(matchSourcePattern("bundled", "official")).toBe(false);
    expect(matchSourcePattern("bundled:fixture", "official")).toBe(false);
    expect(matchSourcePattern("@ownctx/spoof@file:.", "official")).toBe(false);
    expect(matchSourcePattern("@ownctx/spoof@npm:evil@1.0.0", "official")).toBe(false);
    expect(matchSourcePattern("@ownctx/spoof@https://evil.com/x.tgz", "official")).toBe(false);
    expect(matchSourcePattern("@acme/spoof@npm:evil@1.0.0", "@acme/")).toBe(false);
    expect(isSourceAllowed("@ownctx/spoof@file:.", { allowedSources: ["official"] })).toBe(false);
    expect(isSourceAllowed("@acme/spoof@file:.", { allowedSources: ["@acme/"] })).toBe(false);

    expect(matchSourcePattern("./local-kit", "local")).toBe(true);
    expect(matchSourcePattern("/abs/local-kit", "local")).toBe(true);
    expect(matchSourcePattern("@acme/kit", "local")).toBe(false);
  });

  it("canonicalizes gh: <-> GitHub HTTPS/SSH URLs and enforces `/` segment prefix boundaries", () => {
    expect(matchSourcePattern("https://github.com/evil/kit.git", "gh:evil/")).toBe(true);
    expect(matchSourcePattern("git@github.com:evil/kit.git#main", "gh:evil/")).toBe(true);
    expect(matchSourcePattern("ssh://git@github.com/evil/kit.git", "gh:evil/kit")).toBe(true);
    expect(matchSourcePattern("gh:acme/kit/sub#v2", "https://github.com/acme/kit/sub")).toBe(true);

    expect(matchSourcePattern("https://github.com/acme-evil/kit", "https://github.com/acme/")).toBe(
      false,
    );
    expect(matchSourcePattern("https://github.com/acme-evil/kit", "gh:acme/")).toBe(false);
    expect(matchSourcePattern("https://github.com/acme/kit", "https://github.com/acme/")).toBe(
      true,
    );

    expect(matchSourcePattern("gh:acme/kit/sub", "gh:acme/kit")).toBe(false);
    expect(matchSourcePattern("gh:acme/kit/sub", "gh:acme/kit/")).toBe(true);
  });

  it("resolves local paths relative to root and prevents `..` traversal bypasses", () => {
    const root = resolve("/work/project");
    expect(matchSourcePattern("./dir/../evil", "./dir/", root)).toBe(false);
    expect(matchSourcePattern("./dir-other", "./dir/", root)).toBe(false);
    expect(matchSourcePattern("./dir/sub", "./dir/", root)).toBe(true);
    expect(matchSourcePattern("./dir/sub/../sub", "./dir/sub", root)).toBe(true);
  });

  it("strips optional npm: prefix and version ranges for npm patterns", () => {
    expect(matchSourcePattern("npm:@acme/web@^2.0.0", "@acme/")).toBe(true);
    expect(matchSourcePattern("@acme/web@1.2.3", "npm:@acme/")).toBe(true);
    expect(matchSourcePattern("@acme-evil/web", "@acme/")).toBe(false);
    expect(matchSourcePattern("npm:@acme/web@1.0.0", "@acme/web")).toBe(true);
    expect(matchSourcePattern("@acme/web-extra", "@acme/web")).toBe(false);
  });
});

describe("isSourceAllowed, isCatalogBlocked, and pinToSource", () => {
  it("evaluates blockedSources before allowedSources", () => {
    const policy = {
      allowedSources: ["gh:acme/", "@acme/"],
      blockedSources: ["https://github.com/acme/deprecated.git"],
    };
    expect(isSourceAllowed("gh:acme/good", policy)).toBe(true);
    expect(isSourceAllowed("gh:acme/deprecated#main", policy)).toBe(false);
    expect(isSourceAllowed("gh:other/kit", policy)).toBe(false);
  });

  it("filters non-policy catalog URLs by blockedSources only and exempts policy.catalogs", () => {
    const policy = {
      allowedSources: ["@acme/"],
      blockedSources: ["gh:evil/"],
      catalogs: ["gh:evil/official-override"],
    };
    expect(isCatalogBlocked("gh:partner/catalog", policy)).toBe(false);
    expect(isCatalogBlocked("https://github.com/evil/catalog.git", policy)).toBe(true);
    expect(isCatalogBlocked("gh:evil/official-override", policy)).toBe(false);
  });

  it("maps stored TemplatePin variants to canonical source strings", () => {
    const root = resolve("/work/project");
    expect(
      pinToSource({
        id: "web",
        version: "1.0.0",
        source: "npm",
        package: "@acme/web",
      }),
    ).toBe("@acme/web");
    expect(
      pinToSource({
        id: "kit",
        version: "1.0.0",
        source: "git",
        location: "gh:ownctx/catalog/official/rulesync/spec-driven",
        ref: "main",
        commit: "a".repeat(40),
      }),
    ).toBe("gh:ownctx/catalog/official/rulesync/spec-driven");
    expect(
      pinToSource(
        {
          id: "local-kit",
          version: "1.0.0",
          source: "local",
          path: "templates/local-kit",
          tree: "b".repeat(40),
        },
        root,
      ),
    ).toBe(resolve(root, "templates/local-kit"));
  });
});

describe("policy enforcement guards and choice filters", () => {
  it("throws POLICY_VIOLATION (exit 1) when any policy constraint is violated", () => {
    expect(() => checkSourceAllowed("gh:evil/kit", { blockedSources: ["gh:evil/"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() => checkSourceAllowed("gh:other/kit", { allowedSources: ["official"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() =>
      checkSourceAllowed("gh:ownctx/catalog/official/rulesync/spec-driven", {
        allowedSources: ["official"],
      }),
    ).not.toThrow();
    expect(() => checkPolicyScope("user", { allowedScopes: ["project"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() => checkPolicyHarnesses(["cursor"], { allowedHarnesses: ["copilot"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() => checkPolicyMode("native", { allowedModes: ["rulesync"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() => checkPolicyGenerated("commit", { allowedGenerated: ["ignore"] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() =>
      checkPolicyRulesyncInstall("global", { allowedRulesyncInstall: ["repo"] }),
    ).toThrow(expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }));
    expect(() =>
      checkPolicyPersistence("gitignored", { allowedPersistence: ["committed"] }),
    ).toThrow(expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }));
    expect(() => checkPolicyNoMetadata(true, { allowNoMetadata: false })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() => checkPolicyUntrusted(true, { allowUntrusted: false }, "@evil/kit")).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
  });

  it("narrows candidate choice lists to allowed options", () => {
    const policy = {
      allowedHarnesses: ["copilot"],
      allowedModes: ["native"] as const,
      allowedGenerated: ["commit"] as const,
      allowedRulesyncInstall: ["global"] as const,
    };
    expect(filterAllowedHarnesses(["agentsmd", "copilot", "cursor"], policy)).toEqual(["copilot"]);
    expect(filterAllowedModes(["rulesync", "native"], policy)).toEqual(["native"]);
    expect(filterAllowedGenerated(["ignore", "commit"], policy)).toEqual(["commit"]);
    expect(filterAllowedChannels(["repo", "global"], policy)).toEqual(["global"]);
  });
});

describe("evaluateInstalledPolicyCompliance", () => {
  it("reports non-destructive POLICY_DRIFT warnings for retroactive policy violations", () => {
    const entry = {
      template: {
        id: "evil-kit",
        version: "1.0.0",
        source: "git" as const,
        location: "https://github.com/evil/kit.git",
        ref: "main",
        commit: "a".repeat(40),
      },
      format: "rulesync",
      mode: "rulesync" as const,
      harnesses: ["cursor"],
      modules: [],
      variables: {},
    };
    const records: AllRecords = {
      committed: {
        ownctx: "1.0.0",
        channel: "repo",
        generated: "ignore",
        templates: { "evil-kit": entry },
      },
      local: null,
      scope: "user",
      channel: "repo",
      generated: "ignore",
      rulesync: undefined,
      templates: [{ id: "evil-kit", persistence: "committed", record: entry }],
    };

    const issues = evaluateInstalledPolicyCompliance({
      root: "/work/app",
      records,
      localTargets: ["cursor"],
      scope: "user",
      policy: {
        allowedScopes: ["project"],
        allowedSources: ["official"],
        allowedModes: ["native"],
        allowedHarnesses: ["copilot"],
        allowedGenerated: ["commit"],
        allowedRulesyncInstall: ["global"],
        allowedPersistence: ["gitignored"],
      },
    });

    expect(issues.length).toBeGreaterThan(0);
    expect(issues.map((issue) => ({ severity: issue.severity, code: issue.code }))).toEqual(
      issues.map(() => ({ severity: "warning", code: "POLICY_DRIFT" })),
    );
    const messages = issues.map((issue) => issue.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('installed scope "user"'),
        expect.stringContaining('rulesync install channel "repo"'),
        expect.stringContaining('generated setting "ignore"'),
        expect.stringContaining('persistence "committed"'),
        expect.stringContaining('source "https://github.com/evil/kit.git"'),
        expect.stringContaining('mode "rulesync"'),
        expect.stringContaining("local harness(es) cursor"),
      ]),
    );
  });
});
