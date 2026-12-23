import { expect, test } from "bun:test";
import { join } from "node:path";

import { Context } from "@deepseek-ai/cordis";

import manifest from "../package.json";
import type * as Plugin from "../src/index.ts";

const PLUGIN = join(import.meta.dir, "..");

test("the bundle's patch adds the plugin under the package's own name", async () => {
  const patch = Bun.YAML.parse(await Bun.file(join(PLUGIN, manifest.dsh.bundle.patch)).text());
  expect(patch).toEqual([{ insert: [{ id: "dsh-shell", name: manifest.name }] }]);
});

test("the built plugin loads in upstream's plugin runtime and says which protocol it speaks", async () => {
  const plugin = (await import(join(PLUGIN, manifest.exports["."]))) as typeof Plugin;
  const context = new Context();
  const lines: unknown[] = [];
  context.logger.exporter({ export: (message) => lines.push(message.args) });

  await context.plugin(plugin);
  expect(lines).toEqual([[`DSH Shell plugin ${manifest.version} loaded (DSH protocol v1)`]]);
});
