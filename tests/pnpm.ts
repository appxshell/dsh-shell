// What pnpm 10 does when dsh adds a folder of this computer as a plugin, or removes it: the line in the profile's manifest,
// and the link in `node_modules`. In its place, so that the tests need neither pnpm nor a registry. Run by Node.js.

import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
}

const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Manifest;
const [verb, what = ""] = process.argv.slice(2).filter((argument) => !argument.startsWith("-"));
const profile = verb === undefined ? undefined : read("package.json");
const dependencies = profile?.dependencies ?? {};
const save = () => writeFileSync("package.json", JSON.stringify({ ...profile, dependencies }, undefined, 2));

if (verb === undefined) {
  console.log("10.0.0");
} else if (verb === "add") {
  const { name } = read(`${what}/package.json`);
  const link = `node_modules/${name}`;
  mkdirSync(dirname(link), { recursive: true });
  rmSync(link, { force: true });
  // A junction, where there are some: a link proper takes rights on Windows that not everyone has.
  symlinkSync(what, link, "junction");
  dependencies[name] = `link:${what}`;
  save();
} else if (verb === "remove" && what in dependencies) {
  rmSync(`node_modules/${what}`, { force: true });
  delete dependencies[what];
  save();
} else {
  console.error(`pnpm ${verb} ${what}: not in these tests`);
  process.exitCode = 1;
}
