import { expect, test } from "bun:test";

import { AddMcpServerRequestSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";

import { describe, referencesIn } from "../src/contents/mcp-servers.ts";

const run = (value: string, secrets: Record<string, string> = {}) =>
  describe(create(AddMcpServerRequestSchema, { at: { case: "commandLine", value }, secrets }), "REF");
const at = (value: string, secrets: Record<string, string> = {}) =>
  describe(create(AddMcpServerRequestSchema, { at: { case: "url", value }, secrets }), "REF");

test("a command line becomes a program and its arguments", () => {
  expect(run(`npx -y "@maps/server" '/Users/me/My files' C:\\maps --zoom=3`).config).toMatchObject({
    command: "npx",
    args: ["-y", "@maps/server", "/Users/me/My files", "C:\\maps", "--zoom=3"],
  });
  expect(() => run(`npx "half`)).toThrow("quotation mark");
  expect(() => run("  ")).toThrow("no program");
});

test("secrets are only where dsh's credentials go", () => {
  const { config, secrets } = run("maps", { MAPS_KEY: "hush" });
  expect(config).toMatchObject({ env: { MAPS_KEY: "${credential:REF_1}" } });
  expect([...secrets]).toEqual([["REF_1", "hush"]]);
  expect(referencesIn(config, "REF")).toEqual(["REF_1"]);
  expect(at("https://maps.example/mcp", { Authorization: "Bearer hush" }).config).toMatchObject({
    url: "https://maps.example/mcp",
    headers: { Authorization: "${credential:REF_1}" },
  });
});

test.each([
  ["maps --api-key hush", "maps --api-key •••"],
  ["maps --api-key=hush", "maps •••"],
  ["maps --header 'Authorization: Bearer hush'", "maps --header •••"],
  ["maps sk1234567890abcdefghij", "maps •••"],
  ["npx -y @modelcontextprotocol/server-filesystem /home/me/2026", undefined],
  ["uvx --from git+https://example.com/maps@v1.2.3 maps --zoom 3", undefined],
])("a secret among the arguments isn't shown: %s", (line, shown = line) => {
  const { at: place, config, secrets } = run(line);
  expect(place.value).toBe(shown);
  expect(JSON.stringify(config)).not.toContain("hush");
  expect(secrets.size).toBe(shown === line ? 0 : 1);
});

test("what comes after the path of an address isn't shown", () => {
  const { at: place, config, secrets } = at("https://me:hush@maps.example/mcp?token=hush");
  expect(place.value).toBe("https://maps.example/mcp");
  expect(config).toMatchObject({ url: "${credential:REF_1}" });
  expect([...secrets.values()]).toEqual(["https://me:hush@maps.example/mcp?token=hush"]);
});

test.each<[string, () => unknown]>([
  ["nothing", () => describe(create(AddMcpServerRequestSchema), "REF")],
  ["another of dsh's credentials", () => run("maps ${credential:DEEPSEEK_API_KEY}")],
  ["an address that isn't safe", () => at("http://maps.example/mcp")],
  ["no address", () => at("maps")],
  ["a name that no variable has", () => run("maps", { "MAPS KEY": "hush" })],
  ["an empty secret", () => run("maps", { MAPS_KEY: "" })],
])("%s is refused", (_, describing) => {
  expect(describing).toThrow();
});
