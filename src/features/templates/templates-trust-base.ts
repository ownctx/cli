// Renders the recorded pin with recorded answers by this ownctx as the trust diff base (or empty
// when recorded by another version that may have rendered fewer kinds), shared by init and upgrade.
import pkg from "../../../package.json" with { type: "json" };
import type { TemplateRecordView } from "../../core/schemas/record-schema.ts";
import { withTemp } from "../../core/temp.ts";
import type { Layout } from "../../engines/engine.ts";
import { fetchPinned } from "./templates-pin.ts";
import { trustRender } from "./templates-trust-render.ts";

/** Where the base's code is read. */
export interface BaseContext {
  readonly layout: Layout | null;
  /** The recorded pin's folder when the caller has it, else fetched again. */
  readonly dir?: string | undefined;
}

/** The code of the project in `root` as `state` records it, or none when another ownctx wrote it. */
export async function trustBase(
  root: string,
  state: TemplateRecordView,
  context: BaseContext,
): Promise<ReturnType<typeof trustRender>> {
  if (state.ownctx !== pkg.version) return [];
  const { layout, dir } = context;
  const sourcesIn = (folder: string) => trustRender(state.answers, folder, layout);
  const sources =
    dir === undefined
      ? await withTemp("trust-base", async (temp) => {
          const fetched = await fetchPinned(root, state.template, () => Promise.resolve(temp));
          return sourcesIn(fetched.dir);
        })
      : sourcesIn(dir);
  return sources;
}
