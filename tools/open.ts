// Opens the app as someone who has just installed dsh does, with upstream's dsh and pnpm from npm, and a model that follows
// a script. First in a window where `app/whole-way.ts` presses the buttons, from a dsh without our plugin to a first
// answer; then the app that `package.ts` has packaged, which finds its dsh again after it was killed, goes on when its
// window is closed, and takes dsh with it when it quits. Pictures of both are in `target/pictures/`.
//
// The app uses this computer's own folders and its own PATH, as it does for a person, and so this runs on a runner only.

import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { $ } from "bun";

import { BUILT, target } from "./package.ts";

const APP = "DSH Shell";
const root = join(import.meta.dir, "..");
const pictures = join(root, "target/pictures");
const system = target();

/** What differs between the systems: where the packaged app is, and where it and the host keep what is theirs. */
const SYSTEMS = {
  linux: {
    program: `${APP}/DSH*`,
    storage: join(homedir(), ".local/share/app.xshell.dsh"),
    state: join(homedir(), ".local/state/dsh-shell"),
  },
  macos: {
    program: `${APP}.app/Contents/MacOS/DSH*`,
    storage: join(homedir(), "Library/Application Support/app.xshell.dsh"),
    state: join(homedir(), "Library/Application Support/dsh-shell"),
  },
  windows: {
    program: `${APP}/DSH*.exe`,
    storage: join(process.env["APPDATA"] ?? "", "app.xshell.dsh"),
    state: join(process.env["LOCALAPPDATA"] ?? "", "dsh-shell"),
  },
};

if (import.meta.main) {
  if (process.env["CI"] === undefined) throw new Error("this changes the folders and the PATH of whoever runs it");
  rmSync(pictures, { recursive: true, force: true });
  mkdirSync(pictures, { recursive: true });

  // `bun run` puts a `node` first in PATH that is Bun, which dsh doesn't run on, and the dsh that our tests use.
  const added = /[\\/](bun-node-[^\\/]*|node_modules[\\/]\.bin)$/;
  process.env["PATH"] = process.env["PATH"]
    ?.split(delimiter)
    .filter((folder) => !added.test(folder))
    .join(delimiter);

  // People's folders have such names.
  const person = join(mkdtempSync(join(tmpdir(), "dsh-shell-")), "王 Ning");
  await install(join(person, "npm"));
  const model = await startModel();
  const env = {
    ...process.env,
    DSH_HOME: join(person, ".dsh"),
    DEEPSEEK_BASE_URL: model.url,
    SHELL: system === "macos" ? "/bin/zsh" : "/bin/bash",
  };
  try {
    await goTheWholeWay(env);
    await openPackaged(env);
  } finally {
    model.stop();
  }
}

/** With npm, dsh and pnpm by the command that the app gives, but into a folder of their own, and that folder into PATH. */
async function install(folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const { engines } = JSON.parse(readFileSync(join(root, "plugin/package.json"), "utf8")) as {
    engines: { dsh: string };
  };
  await $`npm install --global --prefix ${folder} @deepseek-ai/dsh@${engines.dsh} pnpm@10`;

  if (system === "windows") {
    const path = (of: string) => `[Environment]::GetEnvironmentVariable('Path', '${of}')`;
    await $`powershell -NoProfile -Command ${`[Environment]::SetEnvironmentVariable('Path', ${path("User")} + ';${folder}', 'User')`}`;
  } else {
    const profile = system === "macos" ? ".zprofile" : ".bash_profile";
    appendFileSync(join(homedir(), profile), `\nexport PATH="$PATH:${folder}/bin"\n`);
  }
}

async function startModel(): Promise<{ url: string; stop: () => void }> {
  const answer = { sequence: ["success"], successText: "你好！有什么想交给我办的？" };
  const scripts = [{ who: "You are the SuperAgent", steps: [{ answer }] }];
  const model = Bun.spawn(["bun", join(root, "tests/model.ts"), JSON.stringify(scripts)], { stdout: "pipe" });
  for await (const said of model.stdout) {
    const { baseURL } = JSON.parse(new TextDecoder().decode(said)) as { baseURL: string };
    return { url: baseURL, stop: () => model.kill() };
  }
  throw new Error("the model didn't start");
}

/** `nsh test` takes only files in the app. This one isn't the app's own, whose tests need no dsh and no window. */
async function goTheWholeWay(env: NodeJS.ProcessEnv): Promise<void> {
  const test = "app/.nsh/whole-way.test.ts";
  const code = `
    import { open, test } from "nsh/test";
    import { wholeWay } from "../whole-way.ts";
    test("the whole way", async () => {
      await wholeWay(await open("../App.tsx", { width: 1100, height: 720, network: "live" }));
    }, 600_000);`;
  mkdirSync(join(root, "app/.nsh"), { recursive: true });
  writeFileSync(join(root, test), code);
  await $`nsh test ${test} --target ${system} --headless`.cwd(root).env(env);
}

async function openPackaged(env: NodeJS.ProcessEnv): Promise<void> {
  const { program, storage, state } = SYSTEMS[system];
  const [found] = [...new Bun.Glob(program).scanSync(BUILT)];
  if (found === undefined) throw new Error(`there is no ${program}: run \`bun run package\` first`);
  // What the person has answered, which the window before kept in a storage of its own.
  mkdirSync(storage, { recursive: true });
  writeFileSync(join(storage, "storage.json"), JSON.stringify({ "use-dsh": "here" }));

  // Linux has no screen on a runner. `nsh test` has one of its own.
  const screen = system === "linux" ? Bun.spawn(["Xvfb", ":77"], { stdout: "ignore", stderr: "ignore" }) : undefined;
  const launch = () =>
    Bun.spawn([join(BUILT, found)], { env: { DISPLAY: ":77", ...env }, stdout: "inherit", stderr: "inherit" });
  /** Where the dsh answers that the app has started. */
  const dsh = () => (JSON.parse(readFileSync(join(state, "dsh.json"), "utf8")) as { origin: string }).origin;
  const answers = async () => (await fetch(dsh())).status > 0;

  let app = launch();
  await until("the packaged app has started dsh", answers);
  const origin = dsh();
  await Bun.sleep(5000);
  await picture("6-packaged-app");

  app.kill("SIGKILL");
  await app.exited;
  if (!(await answers())) throw new Error("dsh ended with the app that was killed");
  app = launch();
  await Bun.sleep(10_000);
  if (dsh() !== origin) throw new Error("the app has started a second dsh instead of taking over its own");
  await picture("7-opened-again");

  if (system === "windows") {
    // Without /F it closes the windows, as a person does.
    await $`taskkill /PID ${app.pid}`;
    await Bun.sleep(3000);
    if (app.exitCode !== null || !(await answers())) throw new Error("the app ended with its window");
    await picture("8-window-closed");
    app.kill();
  } else if (system === "macos") {
    await $`osascript -e ${`quit app "${APP}"`}`;
    await until("the app has quit", () => app.exitCode !== null);
    await until("its dsh has ended", async () => !(await fetch(origin).then(Boolean, () => false)));
  } else {
    app.kill();
    screen?.kill();
  }
}

async function until(what: string, holds: () => boolean | Promise<boolean>, tries = 300): Promise<void> {
  if (await Promise.try(holds).catch(() => false)) return;
  if (tries === 0) throw new Error(`not within a minute: ${what}`);
  await Bun.sleep(200);
  return until(what, holds, tries - 1);
}

/** The whole screen. On Linux the app is on one that nothing here can take a picture of. */
async function picture(name: string): Promise<void> {
  const file = join(pictures, `${name}.png`);
  if (system === "macos") await $`screencapture -x ${file}`;
  if (system === "windows") {
    const script = `
      Add-Type -AssemblyName System.Windows.Forms, System.Drawing
      $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $picture = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
      [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
      $picture.Save('${file}')`;
    await $`powershell -NoProfile -Command ${script}`;
  }
}
