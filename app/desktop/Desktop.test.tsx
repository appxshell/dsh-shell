import { expect, open, test } from "nsh/test";

type Item = { label?: string } | false;
/** What the app gave the tray last. */
type Shown = { tooltip: string; title: { text: string }[]; menu: Item[] } | null;

const opened = async (platform: "macos" | "windows" | "linux", storage: Record<string, string> = {}) => {
  const seen: { tray?: Shown } = {};
  const set = (options: Shown) => {
    seen.tray = options;
  };
  const app = await open("./fake-desktop.tsx", { platform, storage, modules: { "nsh/desktop": { "Tray.set": set } } });
  return { app, seen, left: () => app.storage().left === "yes" };
};

const QUESTION = "Quit while work is under way?";

for (const platform of ["macos", "windows", "linux"] as const) {
  test(`on ${platform} the app goes on without its window, and shows it when it is opened again`, async () => {
    const { app, left } = await opened(platform);
    await app.window("main").pressClose();
    expect(app.window("main").state()?.visible).toBe(false);
    expect(app.quit() || left()).toBe(false);

    await app.reopen();
    expect(app.window("main").state()?.visible).toBe(true);
    expect(app.shows("The app")).toBe(true);
  });
}

test("without a host the app ends with its window, but on macOS", async () => {
  const linux = await opened("linux");
  await linux.app.press("role:button[Stop using it]");
  expect(linux.seen.tray).toBe(null);
  await linux.app.window("main").pressClose();
  expect(linux.app.quit()).toBe(true);

  const macos = await opened("macos");
  await macos.app.press("role:button[Stop using it]");
  await macos.app.window("main").pressClose();
  expect(macos.app.quit()).toBe(false);
});

test("the tray says whether this computer is ready and how much waits for the person", async () => {
  const tasks = "TASK_STATE_INPUT_REQUIRED TASK_STATE_WORKING TASK_STATE_AUTH_REQUIRED";
  const { app, seen } = await opened("macos", { tasks });
  await app.waitUntil(() => seen.tray?.title[0]?.text === "2");
  const labels = () => seen.tray?.menu.flatMap((item) => (item && item.label) || []);
  expect(labels()).toEqual(["Ready", "Needs you: 2", "Open DSH Shell", "Quit DSH Shell"]);

  await app.press("role:button[Lose dsh]");
  expect(seen.tray?.tooltip).toBe("DSH Shell · Not ready");
});

test("with nothing under way, quitting lets go of the host and asks nothing", async () => {
  const { app, left } = await opened("linux", { tasks: "TASK_STATE_COMPLETED TASK_STATE_INPUT_REQUIRED" });
  await app.quitRequest();
  expect(app.shows(QUESTION)).toBe(false);
  expect(left()).toBe(true);
  expect(app.quit()).toBe(true);
});

const BUSY = { "a task": { tasks: "TASK_STATE_COMPLETED TASK_STATE_WORKING" }, "an answer": { answering: "yes" } };
for (const [what, storage] of Object.entries(BUSY)) {
  test(`quitting asks before it stops ${what}, also with the window closed`, async () => {
    const { app, left } = await opened("linux", storage);
    await app.window("main").pressClose();
    await app.quitRequest();
    expect(app.window("main").state()?.visible).toBe(true);
    await app.waitFor(QUESTION);
    await app.press("id:quit-question-cancel");
    await app.waitFor(QUESTION, { state: "gone" });
    expect(app.quit() || left()).toBe(false);

    await app.quitRequest();
    await app.press("id:quit-question-confirm");
    expect(left()).toBe(true);
    expect(app.quit()).toBe(true);
  });
}

test("a dsh that is gone has nothing to stop", async () => {
  const { app } = await opened("linux", { tasks: "TASK_STATE_WORKING" });
  await app.press("role:button[Lose dsh]");
  await app.quitRequest();
  expect(app.quit()).toBe(true);
});
