import { expect, open, test } from "nsh/test";

/** A computer that lacks something. */
const opened = (lacks: string, storage: Record<string, string> = {}) =>
  open("./fake-setup.tsx", { platform: "macos", storage: { lacks, ...storage } });

test("from nothing to ready, one step at a time", async () => {
  const app = await opened("node");
  await app.waitFor("Step 1 of 3");
  expect(app.shows("Install Node.js")).toBe(true);
  expect(app.shows("id:command")).toBe(false);

  await app.press("role:button[Install]");
  await app.waitFor("Install DeepSeek Harness");
  expect(app.shows("npm install --global @deepseek-ai/dsh@1.2.3 pnpm@10")).toBe(true);
  await app.press("role:button[Copy command]");
  await app.waitFor("role:button[Copied]");

  await app.press("role:button[Install]");
  await app.waitFor("Step 2 of 3");
  expect(app.storage().asked).toBe(undefined);
  await app.press("role:button[Add the plugin]");
  await app.waitFor("Step 3 of 3");
  expect(app.storage().asked).toBe("plugin");

  expect(app.shows("Searching the web costs extra: DeepSeek bills each search apart from the model.")).toBe(true);
  await app.type("id:model-key", "sk-made-up");
  await app.press("role:button[Save key]");
  await app.waitFor("Chat");
  expect(app.storage().asked).toBe("key sk-made-up");
  expect(app.shows("id:setup")).toBe(false);
});

for (const lacks of ["node", "dsh", "older", "pnpm", "plugin", "otherPlugin", "key"]) {
  test(`"Not now" leaves everything as it is, and the person can go on later: ${lacks}`, async () => {
    const app = await opened(lacks);
    await app.press("role:button[Not now]");
    await app.waitFor("role:button[Go on setting up]");
    expect(app.shows("id:setup")).toBe(false);
    // What is wrong shows over every page.
    expect(app.shows("id:host-line")).toBe(true);
    expect(app.storage().asked).toBe(undefined);
    await app.press("role:button[Go on setting up]");
    await app.waitFor("id:setup");
  });
}

test("a dsh that is too old is updated, and a newer one wants a newer app", async () => {
  const older = await opened("older");
  await older.waitFor("This computer has dsh 1.0.0, which is too old for this app.");
  expect(older.shows("id:command")).toBe(true);

  const newer = await opened("newer");
  await newer.waitFor("This computer has dsh 9.0.0, which is newer than this app knows. Update DSH Shell.");
  expect(newer.shows("id:command")).toBe(false);
});

test("a plugin that dsh doesn't take can be tried again", async () => {
  const app = await opened("plugin", { fails: "ERR_SETUP_PLUGIN" });
  await app.press("role:button[Add the plugin]");
  await app.waitFor("dsh didn't take the plugin: as the test says");
  await app.press("role:button[Add the plugin]");
  await app.waitFor("Step 3 of 3");
});

test("a dsh that the person started has to be started again for a new plugin", async () => {
  const app = await opened("otherPlugin", { theirs: "yes" });
  await app.press("role:button[Update the plugin]");
  await app.waitFor(
    "The plugin is updated. The dsh that runs now is one you started yourself, so stop it and start it again.",
  );
  expect(app.shows("role:button[Update the plugin]")).toBe(false);
});

for (const [code, words] of [
  ["ERR_SETUP_KEY_REFUSED", "DeepSeek doesn't take this key. Check that you copied all of it."],
  [
    "ERR_SETUP_KEY_NOT_TRIED",
    "DeepSeek can't be reached, so the key couldn't be tried and isn't saved. Check your internet connection, then try again.",
  ],
] as const) {
  test(`a key that isn't kept stays to be corrected: ${code}`, async () => {
    const app = await opened("key", { fails: code });
    await app.type("id:model-key", "sk-made-up");
    await app.press("role:button[Save key]");
    await app.waitFor(words);
    await app.press("role:button[Save key]");
    await app.waitFor("Chat");
  });
}

test("the key can be changed later, and only then is asked for again", async () => {
  const app = await opened("nothing");
  await app.press("role:button[Settings]");
  await app.press("role:button[Change the model key]");
  await app.press("role:button[Not now]");
  expect(app.storage().asked).toBe(undefined);
  await app.press("role:button[Change the model key]");
  await app.type("id:model-key", "sk-another");
  await app.press("role:button[Save key]");
  await app.waitFor("The new key is saved. What you say next uses it.");
  expect(app.storage().asked).toBe("key sk-another");
  expect(app.shows("id:model-key")).toBe(false);
});

test("nothing is asked of the person while nobody knows whether anything is missing", async () => {
  const app = await opened("time");
  await app.waitFor("Looking for dsh…");
  expect(app.shows("id:setup") || app.shows("id:shell")).toBe(false);
  await app.press("role:button[Install]");
  await app.waitFor("id:setup");
});

test("once it has worked, a dsh that goes away takes nothing from the person's sight", async () => {
  const app = await opened("nothing");
  await app.waitFor("What can I do for you?");
  expect(app.shows("id:host-line")).toBe(false);
  await app.press("role:button[Stop dsh]");
  await app.waitFor("dsh doesn't answer. Trying again.");
  expect(app.shows("What can I do for you?")).toBe(true);
  // Without it there is nothing for another device to use.
  await app.press("role:button[Settings]");
  await app.waitFor("My computers");
  expect(app.shows("role:button[Add a device]")).toBe(false);
});

test("a code shows until a device has used it", async () => {
  const app = await opened("nothing");
  await app.press("role:button[Settings]");
  await app.press("role:button[Add a device]");
  await app.waitFor("link1code");
  expect(app.shows("id:qr-code")).toBe(true);
  expect(app.shows("No relay is connected, so only a device on the same network can use it.")).toBe(true);

  await app.press("role:button[Cancel]");
  await app.waitFor("link1code", { state: "gone" });

  await app.press("role:button[Add a device]");
  await app.waitFor("link1code");
  await app.press("role:button[Another device]");
  await app.waitFor("My iPhone has paired");
  expect(app.shows("link1code")).toBe(false);
});
