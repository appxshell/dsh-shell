// The rules of docs/ARCHITECTURE.md that a script can judge, run by `check`. Any finding fails.

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

import { staleVersions } from "./versions.ts";

/** The parts written in TypeScript, and the part each may import from. */
const TYPESCRIPT_PARTS = { app: ["protocol"], plugin: ["protocol"], protocol: [] } as const;
/** The crates of ours, and NSH's, that each part written in Rust may depend on. `tests/` may use them all. */
const RUST_PARTS = {
  protocol: [],
  host: ["dsh-protocol", "xshell-link-rust"],
  cli: ["dsh-host"],
  "app/ext/host": ["dsh-host", "nsh-core"],
} as const;
/** The host as a module for the app, the systems that have one, and the one file that loads it. */
const HOST_MODULE = {
  name: "dsh-host-nsh",
  targets: ["linux", "macos", "windows"],
  loadedBy: "app/connection/here.ts",
};

/** Every file in TypeScript below a folder, by its path from there, which is written alike on every system. */
function typescriptIn(folder: string): string[] {
  return [...new Bun.Glob("**/*.{ts,tsx}").scanSync(folder)].map((path) => path.replaceAll(sep, "/"));
}

/** A top-level folder that `## Layout` doesn't list. */
export function layout(root: string): string[] {
  const architecture = readFileSync(join(root, "docs/ARCHITECTURE.md"), "utf8");
  const block = /^## Layout\n+```\n([\s\S]*?)```/m.exec(architecture)?.[1] ?? "";
  const listed = new Set([...block.matchAll(/^([\w-]+)\//gm)].map((match) => match[1]));
  const ignored = new Set(["node_modules", "target"]);
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .filter(({ name }) => !listed.has(name) && !ignored.has(name))
    .map(({ name }) => `${name}/: not listed in docs/ARCHITECTURE.md, "Layout"`);
}

/** An import from one part into another that "Layers" doesn't allow. */
export function layers(root: string): string[] {
  const findings: string[] = [];
  // Bun's own import scanner leaves out `import type`, which crosses a layer just the same.
  const imports = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g;

  for (const [part, allowed] of Object.entries(TYPESCRIPT_PARTS)) {
    const folder = join(root, part);
    const packages = allowed.map((name) => `@appxshell/dsh-${name}`);
    for (const path of typescriptIn(folder)) {
      if (/(^|\/)(node_modules|gen)\//.test(path)) continue;
      const file = join(folder, path);
      for (const [, imported = ""] of readFileSync(file, "utf8").matchAll(imports)) {
        const outside = imported.startsWith(".") && !resolve(file, "..", imported).startsWith(folder + sep);
        const ours =
          imported.startsWith("@appxshell/") && !packages.some((name) => `${imported}/`.startsWith(`${name}/`));
        if (outside || ours) findings.push(`${part}/${path}: may not import "${imported}"`);
      }
    }
  }

  for (const [part, allowed] of Object.entries(RUST_PARTS)) {
    const crates = new Set<string>(allowed);
    const manifest = Bun.TOML.parse(readFileSync(join(root, part, "Cargo.toml"), "utf8")) as {
      dependencies?: Record<string, unknown>;
    };
    for (const crate of Object.keys(manifest.dependencies ?? {})) {
      if (/^(dsh|xshell|nsh)(-|$)/.test(crate) && !crates.has(crate)) {
        findings.push(`${part}/Cargo.toml: may not depend on "${crate}"`);
      }
    }
  }
  return findings;
}

/** What would put the host into a phone's build, or have more than one place in the app know of it. */
export function hostModule(root: string): string[] {
  const { name, targets, loadedBy } = HOST_MODULE;
  const findings: string[] = [];
  const { dependencies } = JSON.parse(readFileSync(join(root, "app/nsh.json"), "utf8")) as {
    dependencies: Record<string, { targets?: string[] } | string>;
  };
  const listed = dependencies[name];
  const linked = typeof listed === "object" ? listed.targets?.toSorted() : undefined;
  if (linked?.join() !== targets.join()) {
    findings.push(`app/nsh.json: ${name} has to have the "targets" ${targets.join(", ")}`);
  }
  for (const path of typescriptIn(join(root, "app"))) {
    const file = `app/${path}`;
    const source = readFileSync(join(root, file), "utf8");
    // Of an `import type` nothing is left in the build.
    const imports = [...source.matchAll(/^import (?!type )[^;]*?from "([^"]+)"|\bimport\("([^"]+)"\)/gm)];
    for (const [, still, loaded] of imports) {
      if (still?.startsWith(name)) findings.push(`${file}: has to load "${still}" with import()`);
      if (loaded?.startsWith(name) && file !== loadedBy)
        findings.push(`${file}: only ${loadedBy} may load "${loaded}"`);
    }
  }
  return findings;
}

/** A copy of the release version that differs from `app/nsh.json`. */
export function versions(root: string): string[] {
  return staleVersions(root).map((file) => `${file}: version differs from app/nsh.json. Run \`bun run fix\``);
}

/** Tests, the plugin's types and what it runs with come from the dsh that it supports, `engines.dsh` in its manifest. */
export function pins(root: string): string[] {
  const manifest = (path: string) =>
    JSON.parse(readFileSync(join(root, path), "utf8")) as {
      engines?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
  const supported = manifest("plugin/package.json").engines?.dsh;
  return ["package.json", "plugin/package.json"].flatMap((path) => {
    const { devDependencies = {}, peerDependencies = {} } = manifest(path);
    return [...Object.entries(devDependencies), ...Object.entries(peerDependencies)]
      .filter(([name, version]) => /^@deepseek-ai\/dsh(-|$)/.test(name) && version !== supported)
      .map(([name]) => `${path}: ${name} has to be ${supported}, engines.dsh in plugin/package.json`);
  });
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const findings = [...layout(root), ...layers(root), ...hostModule(root), ...versions(root), ...pins(root)];
  for (const finding of findings) console.error(finding);
  if (findings.length > 0) process.exitCode = 1;
}
