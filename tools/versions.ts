// The release version is written once, in `app/nsh.json`. `fix` copies it to the other manifests; `gate.ts` reports a
// copy that differs.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Every copy of the version: the file, and what stands around the version in it. */
const COPIES = [
  { file: "plugin/package.json", pattern: /(^ {2}"version": ")([^"]*)(")/m },
  { file: "protocol/package.json", pattern: /(^ {2}"version": ")([^"]*)(")/m },
  { file: "Cargo.toml", pattern: /(^\[workspace\.package\]\nversion = ")([^"]*)(")/m },
] as const;

export function releaseVersion(root: string): string {
  const { version } = JSON.parse(readFileSync(join(root, "app/nsh.json"), "utf8")) as { version: string };
  return version;
}

/** The files whose copy differs from the release version. With `write`, it is corrected in them. */
export function staleVersions(root: string, write = false): string[] {
  const version = releaseVersion(root);
  return COPIES.filter(({ file, pattern }) => {
    const text = readFileSync(join(root, file), "utf8");
    if (pattern.exec(text)?.[2] === version) return false;
    if (write) writeFileSync(join(root, file), text.replace(pattern, `$1${version}$3`));
    return true;
  }).map(({ file }) => file);
}

if (import.meta.main) {
  for (const file of staleVersions(join(import.meta.dir, ".."), true)) console.log(`${file}: version updated`);
}
