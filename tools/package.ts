// Packages the app for the system this runs on, without a signature of ours, into `target/app/`.

import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

import { $ } from "bun";

const TARGETS = { linux: "linux", darwin: "macos", win32: "windows" } as const;
const root = join(import.meta.dir, "..");

/** Where the packaged app is, as it runs. */
export const BUILT = join(root, "target/package");

/** What the system calls itself for NSH. */
export function target(): (typeof TARGETS)[keyof typeof TARGETS] {
  const found = Object.entries(TARGETS).find(([platform]) => platform === process.platform)?.[1];
  if (found === undefined) throw new Error(`the app has no build for ${process.platform}`);
  return found;
}

if (import.meta.main) {
  const kept = join(root, "target/app");
  for (const folder of [BUILT, kept]) rmSync(folder, { recursive: true, force: true });
  mkdirSync(kept, { recursive: true });

  // A Mac on Apple silicon runs nothing without a signature. This one names nobody.
  const signature = target() === "macos" ? ["--sign", "-"] : [];
  await $`nsh package app --target ${target()} ${signature} -o ${BUILT}`.cwd(root);

  const archives = [...new Bun.Glob("*.{zip,tar.gz}").scanSync(BUILT)];
  if (archives.length !== 1) throw new Error(`nsh package wrote ${archives.length} archives, not one`);
  for (const archive of archives) copyFileSync(join(BUILT, archive), join(kept, basename(archive)));
}
