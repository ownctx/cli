// Private registry configured via `.npmrc`: routes default, `@ownctx`, and `@acme` to
// `./fake-registry.ts` while sending all other hosts to a refusing proxy with an isolated npm cache.
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeRegistry, type Published } from "./fake-registry.ts";
import { sandbox } from "./sandbox.ts";
import type { Scratch } from "./scratch.ts";

export interface PrivateRegistry extends AsyncDisposable {
  /** The hosts npm asked the proxy for since the last `project()`. */
  readonly proxied: readonly string[];
  /** A sandbox whose `.npmrc` names the registry, its children's npm behind the proxy. */
  readonly project: () => Promise<Scratch>;
}

/** Serves `published` as the registry a project's `.npmrc` names, every other host refused. */
export async function privateRegistry(published: readonly Published[]): Promise<PrivateRegistry> {
  const proxied: string[] = [];
  const proxy = createServer((req, res) => {
    proxied.push(req.headers.host ?? req.url ?? "");
    res.writeHead(502).end();
  });
  proxy.on("connect", (req, socket) => {
    proxied.push(req.url ?? "");
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  await new Promise<void>((resolve) => {
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const address = proxy.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const proxyUrl = `http://127.0.0.1:${String(port)}`;
  const registry = await fakeRegistry(published);
  const npmCache = await mkdtemp(join(tmpdir(), "ownctx-npm-cache-"));
  const npmrc = ["registry", "@ownctx:registry", "@acme:registry"]
    .map((key) => `${key}=${registry.url}\n`)
    .join("");
  return {
    proxied,
    project: () => {
      proxied.length = 0;
      return sandbox({
        files: { ".npmrc": npmrc },
        npmCache,
        set: {
          "npm_config_@ownctx:registry": undefined,
          npm_config_registry: undefined,
          npm_config_proxy: proxyUrl,
          npm_config_https_proxy: proxyUrl,
          // The fake registry itself, on the loopback interface, is reached directly.
          npm_config_noproxy: "127.0.0.1",
        },
      });
    },
    [Symbol.asyncDispose]: async () => {
      await registry[Symbol.asyncDispose]();
      proxy.closeAllConnections();
      await new Promise<void>((resolve) => {
        proxy.close(() => {
          resolve();
        });
      });
      await rm(npmCache, { recursive: true, force: true });
    },
  };
}
