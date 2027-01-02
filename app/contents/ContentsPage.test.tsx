import { expect, open, test } from "nsh/test";

/** What is in the trip's Space, opened from the list. */
async function contents(options: Parameters<typeof open>[1] = {}) {
  const app = await open("./fake-contents.tsx", { platform: "macos", ...options });
  await app.press("Trip to Kyoto");
  await app.press("role:button[Settings]");
  await app.waitFor("role:button[Add tools]");
  return app;
}

type App = Awaited<ReturnType<typeof contents>>;

/** The last request for a change, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;

async function fillIn(app: App, name = "Maps", key = "hush") {
  await app.press("role:button[Add tools]");
  await app.type("id:name", name);
  await app.type("id:at", "npx -y some-maps");
  await app.press("role:button[Add a key]");
  await app.type("id:secret-name", "MAPS_KEY");
  await app.type("id:secret-value", key);
}

test("the default space has no settings", async () => {
  const app = await open("./fake-contents.tsx", { platform: "macos" });
  await app.press("Chat");
  await app.waitFor("id:draft");
  expect(app.shows("role:button[Settings]")).toBe(false);
});

test("tools are added once the person has read what that means", async () => {
  const app = await contents();
  await fillIn(app);
  expect(app.shows("This runs someone else's program on your computer")).toBe(true);
  expect(app.shows("You are asked each time before one of these tools is used.")).toBe(true);
  await app.press("role:button[Run it and add]");
  await app.waitFor("Tools: 2 · asks you first · npx -y some-maps");
  expect(app.shows("Maps")).toBe(true);
  const expected = {
    spaceId: "trip",
    title: "Maps",
    commandLine: "npx -y some-maps",
    secrets: { MAPS_KEY: "hush" },
  };
  expect(asked(app)).toEqual(expected);
});

test("tools that only look things up are used without asking", async () => {
  const app = await contents();
  await fillIn(app);
  await app.press("id:only-reads");
  expect(app.shows("The Bots use these tools without asking you each time.")).toBe(true);
  await app.press("role:button[Run it and add]");
  await app.waitFor("Tools: 2 · npx -y some-maps");
  expect(asked(app)).toMatchObject({ onlyReads: true });
});

test("tools that don't work aren't added, and what was typed stays", async () => {
  const app = await contents();
  await fillIn(app, "Broken");
  await app.press("role:button[Run it and add]");
  const why = "this computer has no program “npx”. Install it first, or check how it is written.";
  await app.waitFor(`It didn't work, so nothing was added: ${why}`);
  expect(app.value("id:at")).toBe("npx -y some-maps");
});

test("a key needs a name and a value", async () => {
  const app = await contents();
  await fillIn(app, "Maps", "");
  const press = app.press("role:button[Run it and add]");
  await expect(press).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(asked(app)).toBe(null);
});

test("another device adds tools at an address only", async () => {
  const app = await contents({ platform: "ios" });
  await app.press("role:button[Add tools]");
  expect(app.shows("A program here")).toBe(false);
  expect(app.shows("This sends what you work on here to someone else's service")).toBe(true);
  await app.type("id:name", "Maps");
  await app.type("id:at", "https://maps.example/mcp");
  await app.press("role:button[Add]");
  await app.waitFor("Tools: 2 · asks you first · https://maps.example/mcp");
  expect(asked(app)).toEqual({ spaceId: "trip", title: "Maps", url: "https://maps.example/mcp" });
});

test("tools are removed after a question", async () => {
  const app = await contents();
  await fillIn(app);
  await app.press("role:button[Run it and add]");
  await app.press("role:button[Remove “Maps”]");
  await app.waitFor("Remove “Maps”?");
  await app.press("id:remove-question >> role:button[Remove]");
  await app.waitFor("Tools: 2 · asks you first · npx -y some-maps", { state: "gone" });
  expect(asked(app)).toEqual({ spaceId: "trip", serverId: "maps" });
});

test("a skill is written, changed and removed", async () => {
  const app = await contents();
  await app.press("role:button[Add a skill]");
  await app.type("id:name", "Packing");
  await app.type("id:when", "Before a trip");
  await app.type("id:what", "Socks first");
  await app.press("role:button[Save]");
  await app.press("Before a trip");
  expect(app.value("id:what")).toBe("Socks first");
  await app.type("id:when", ", always");
  await app.press("role:button[Save]");
  await app.waitFor("Before a trip, always");
  const skill = { id: "packing", title: "Packing", description: "Before a trip, always", instructions: "Socks first" };
  expect(asked(app)).toEqual({ spaceId: "trip", skill });

  await app.press("role:button[Remove “Packing”]");
  await app.press("id:remove-question >> role:button[Remove]");
  await app.waitFor("Before a trip, always", { state: "gone" });
  expect(asked(app)).toEqual({ spaceId: "trip", skillId: "packing" });
});
