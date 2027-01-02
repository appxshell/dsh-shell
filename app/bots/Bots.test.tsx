import { expect, open, test } from "nsh/test";

const FAKE = "./fake-bots.tsx";

type App = Awaited<ReturnType<typeof open>>;

/** The Bots, opened from a window that is as wide as on a desktop. */
async function bots() {
  const app = await open(FAKE, { platform: "macos", width: 1180, height: 780 });
  await app.waitFor("Bookkeeper");
  await app.press("id:sidebar >> Bots");
  await app.waitFor("id:bots");
  return app;
}

/** The last request for a change, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;

test("what the SuperAgent drafts is saved after a look, changed or not", async () => {
  const app = await open(FAKE, { platform: "macos" });
  await app.waitFor("id:bot-draft-card >> Your bills");
  await app.press("role:button[Look it over and save]");
  expect(app.value("id:name")).toBe("Bookkeeper");
  expect(app.value("id:examples")).toBe("Sort my bills");
  await app.type("id:instructions", "Round up");
  await app.type("id:examples", "\n\nWhat did I spend?");
  await app.press("role:button[Make this Bot]");
  // Back in the conversation, which says that it is there.
  await app.waitFor("id:bot-draft-card >> Ready");
  expect(asked(app)).toEqual({
    botId: "bot0b00b00b",
    name: "Bookkeeper",
    covers: "Your bills",
    examples: ["Sort my bills", "What did I spend?"],
    instructions: "Round up",
  });
  await app.press("id:bot-draft-card >> role:button[Open]");
  await app.waitFor("Round up");
});

test("two Bots can't have the same name, and what was typed stays", async () => {
  const app = await open(FAKE, { platform: "macos" });
  await app.press("role:button[Look it over and save]");
  await app.clear("id:name");
  await app.type("id:name", "Cook");
  await app.press("role:button[Make this Bot]");
  await app.waitFor("There is a Bot called “Cook” already.");
  expect(app.value("id:name")).toBe("Cook");
  expect(asked(app)).toBe(null);
});

test("one of the person's can be changed, put away and used again", async () => {
  const app = await bots();
  await app.press("What to eat");
  await app.waitFor("Nothing with meat");
  await app.waitFor("Works in it");
  await app.press("role:button[Change]");
  await app.type("id:instructions", " or fish");
  await app.press("role:button[Save]");
  await app.waitFor("Nothing with meat or fish");

  await app.press("role:button[Put away]");
  await app.waitFor("You have put this Bot away. It gets no new work, and goes on where it works already.");
  expect(asked(app)).toEqual({ botId: "bot0c00c00c", archived: true });
  await app.press("role:button[Back]");
  await app.press("Put away (1)");
  await app.press("What to eat");
  await app.press("role:button[Use it again]");
  await app.waitFor("role:button[Put away]");
});

test("one that comes with the app says what to ask it, and can't be changed", async () => {
  const app = await bots();
  await app.press("Writes, rewrites, shortens and translates texts");
  await app.waitFor("What it has learned");
  expect(app.shows("role:button[Change]")).toBe(false);
  await app.press("Write an invitation to our street party");
  await app.waitFor("id:space");
  expect(app.value("id:draft")).toBe("Write an invitation to our street party");
});

test("a new one begins with the SuperAgent", async () => {
  const app = await bots();
  await app.press("role:button[New Bot]");
  await app.waitFor("id:space");
  expect(app.value("id:draft")).toBe("Make me a Bot that ");
});

test("one like a built-in one begins there too", async () => {
  const app = await bots();
  await app.press("Writes, rewrites, shortens and translates texts");
  await app.press("role:button[Make one like it]");
  await app.waitFor("id:space");
  expect(app.value("id:draft")).toBe("Make me a Bot like “Writer”, but ");
});

test("a phone has them in its settings", async () => {
  const app = await open(FAKE, { platform: "ios" });
  await app.press("role:button[Settings]");
  await app.press("Who works for you beside your SuperAgent, and Bots of your own");
  await app.waitFor("id:bots >> Cook");
});
