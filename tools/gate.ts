// The rules of docs/ARCHITECTURE.md that a script can judge, run by `check`. Any finding fails.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { staleVersions } from "./versions.ts";

/** The parts written in TypeScript, and the part each may import from. */
const TYPESCRIPT_PARTS = { app: ["protocol"], plugin: ["protocol"], protocol: [] } as const;
/** The crates of ours, and NSH's, that each part written in Rust may depend on. `tests/` may use them all. */
const RUST_PARTS = {
  protocol: [],
  host: ["dsh-protocol", "xshell-link-rust"],
  cli: ["dsh-host"],
} as const;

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
    for (const path of new Bun.Glob("**/*.{ts,tsx}").scanSync(folder)) {
      if (/(^|[/\\])(node_modules|gen)[/\\]/.test(path)) continue;
      const file = join(folder, path);
      for (const [, imported = ""] of readFileSync(file, "utf8").matchAll(imports)) {
        const outside = imported.startsWith(".") && !resolve(file, "..", imported).startsWith(folder + sep);
        const ours =
          imported.startsWith("@appxshell/") && !packages.some((name) => `${imported}/`.startsWith(`${name}/`));
        if (outside || ours) findings.push(`${relative(root, file)}: may not import "${imported}"`);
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
  const findings = [...layout(root), ...layers(root), ...versions(root), ...pins(root)];
  for (const finding of findings) console.error(finding);
  if (findings.length > 0) process.exitCode = 1;
}
