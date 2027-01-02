import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { hostModule, layers, layout, pins, versions } from "./gate.ts";
import { staleVersions } from "./versions.ts";

let root: string;

function write(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dsh-shell-gate-"));
  write({
    "docs/ARCHITECTURE.md":
      "## Layout\n\n```\napp/       the app\n  ext/     crates\nplugin/    the plugin\ndocs/\n```\n",
    "app/nsh.json": '{ "version": "0.2.0" }',
    "app/App.tsx": 'import { DSH_VERSION } from "@appxshell/dsh-protocol";\nimport { Home } from "./Home";\n',
    "plugin/package.json": '{\n  "name": "plugin",\n  "version": "0.2.0"\n}\n',
    "protocol/package.json": '{\n  "name": "protocol",\n  "version": "0.2.0"\n}\n',
    "protocol/Cargo.toml": "",
    "host/Cargo.toml": "[dependencies]\ndsh-protocol.workspace = true\nxshell-link-rust.workspace = true\n",
    "cli/Cargo.toml": "[dependencies]\ndsh-host.workspace = true\n",
    "app/ext/host/Cargo.toml": '[dependencies]\ndsh-host.workspace = true\nnsh-core = "0.12"\n',
    "Cargo.toml": '[workspace.package]\nversion = "0.2.0"\n',
  });
});

afterEach(() => rmSync(root, { recursive: true }));

test("a folder that Layout doesn't list is reported", () => {
  expect(layout(root).toSorted()).toEqual([
    'cli/: not listed in docs/ARCHITECTURE.md, "Layout"',
    'host/: not listed in docs/ARCHITECTURE.md, "Layout"',
    'protocol/: not listed in docs/ARCHITECTURE.md, "Layout"',
  ]);
});

test("a part uses only what its layer allows", () => {
  expect(layers(root)).toEqual([]);

  write({
    "app/bad.ts": 'import type { Space } from "../plugin/src/spaces";\n',
    "plugin/src/bad.ts": 'import { App } from "@appxshell/dsh";\n',
    "protocol/bad.ts": 'export * from "@appxshell/dsh-plugin";\n',
    "host/Cargo.toml": '[dependencies]\nnsh = "0.12"\n',
    "cli/Cargo.toml": "[dependencies]\ndsh-protocol.workspace = true\n",
  });
  expect(layers(root).toSorted()).toEqual([
    'app/bad.ts: may not import "../plugin/src/spaces"',
    'cli/Cargo.toml: may not depend on "dsh-protocol"',
    'host/Cargo.toml: may not depend on "nsh"',
    'plugin/src/bad.ts: may not import "@appxshell/dsh"',
    'protocol/bad.ts: may not import "@appxshell/dsh-plugin"',
  ]);
});

test("the release version is copied from app/nsh.json", () => {
  expect(versions(root)).toEqual([]);

  write({ "app/nsh.json": '{ "version": "0.3.0" }' });
  expect(versions(root)).toHaveLength(3);
  staleVersions(root, true);
  expect(versions(root)).toEqual([]);
  expect(readFileSync(join(root, "Cargo.toml"), "utf8")).toBe('[workspace.package]\nversion = "0.3.0"\n');
});

test("the tests and the plugin's types come from the dsh that the plugin supports", () => {
  const dsh = (version: string) =>
    JSON.stringify({ devDependencies: { "@deepseek-ai/dsh": version, "@deepseek-ai/dsh-llm-mock-server": version } });
  write({ "plugin/package.json": '{ "engines": { "dsh": "0.3.0" } }', "package.json": dsh("0.3.0") });
  expect(pins(root)).toEqual([]);

  write({ "package.json": dsh("0.2.0") });
  expect(pins(root)).toHaveLength(2);

  const types = { "@deepseek-ai/cordis": "4.2.1", "@deepseek-ai/dsh-cmdline": "0.2.0" };
  const plugin = { engines: { dsh: "0.2.0" }, devDependencies: types };
  write({ "plugin/package.json": JSON.stringify(plugin) });
  expect(pins(root)).toEqual([]);

  const peers = { "@deepseek-ai/dsh-tools": "0.1.0" };
  write({ "plugin/package.json": JSON.stringify({ ...plugin, peerDependencies: peers }) });
  expect(pins(root)).toHaveLength(1);
});

test("the host is built into the desktop app only, and one file loads it", () => {
  const nshJson = (targets: string[]) =>
    JSON.stringify({ dependencies: { "dsh-host-nsh": { path: "./ext/host", targets } } });
  write({
    "app/nsh.json": nshJson(["macos", "windows", "linux"]),
    "app/connection/here.ts":
      'import type { Status } from "dsh-host-nsh/native";\nconst load = () => import("dsh-host-nsh/native");\n',
  });
  expect(hostModule(root)).toEqual([]);

  write({
    "app/nsh.json": nshJson(["macos", "windows", "linux", "ios"]),
    "app/bad.ts": 'import { Host } from "dsh-host-nsh/native";\n',
    "app/worse.ts": 'const load = () => import("dsh-host-nsh/native");\n',
  });
  expect(hostModule(root).toSorted()).toEqual([
    'app/bad.ts: has to load "dsh-host-nsh/native" with import()',
    'app/nsh.json: dsh-host-nsh has to have the "targets" linux, macos, windows',
    `app/worse.ts: only ${join("app", "connection", "here.ts")} may load "dsh-host-nsh/native"`,
  ]);
});
