// Generates the TypeScript types in `gen/` from `proto/`. With `--check` it changes nothing and fails when they are out
// of date. The Rust crate generates its own on every build (`build.rs`).

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = import.meta.dir;

async function generate(into: string): Promise<void> {
  await Bun.$`buf generate --output ${into}`.cwd(HERE);
}

function files(root: string): Map<string, string> {
  const paths = [...new Bun.Glob("**/*").scanSync(root)].toSorted();
  return new Map(paths.map((path) => [path, readFileSync(join(root, path), "utf8")]));
}

if (process.argv.includes("--check")) {
  const scratch = mkdtempSync(join(tmpdir(), "dsh-protocol-"));
  try {
    await generate(scratch);
    if (!Bun.deepEquals(files(join(scratch, "gen")), files(join(HERE, "gen")))) {
      console.error("protocol/gen is out of date with protocol/proto. Run `bun run fix`.");
      process.exitCode = 1;
    }
  } finally {
    rmSync(scratch, { recursive: true });
  }
} else {
  await generate(HERE);
}
