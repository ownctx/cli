// Feature tests for dedicated `ownctx reconfigure [template]`.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { reconfigureTemplate } from "./install-reconfigure.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };

describe("reconfigureTemplate (ownctx reconfigure)", () => {
  it("refuses cleanly when non-interactive (--yes / --no-input / off TTY)", async () => {
    await using dir = await createFixture({});
    await expect(
      reconfigureTemplate(dir.path, { yes: true }, recording(), SETTINGS),
    ).rejects.toMatchObject({
      code: "RECONFIGURE_NEEDS_TTY",
      exitCode: 2,
    });

    await expect(
      reconfigureTemplate(dir.path, { noInput: true }, recording(), SETTINGS),
    ).rejects.toMatchObject({
      code: "RECONFIGURE_NEEDS_TTY",
      exitCode: 2,
    });
  });
});
