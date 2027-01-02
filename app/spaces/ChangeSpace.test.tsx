import { expect, open, test } from "nsh/test";

const WIDE = { platform: "macos", width: 1180, height: 900 } as const;
const PHONE = { platform: "ios", width: 390, height: 844 } as const;

/** The settings of the trip's space. */
async function settings(options: typeof WIDE | typeof PHONE = WIDE) {
  const app = await open("./fake-new-space.tsx", options);
  if (options.platform === "ios") await app.nativeEvent("id:tabs", "change", 2);
  await app.press("Trip to Kyoto");
  if (options.platform === "ios") await app.press("role:button[About this Space]");
  await app.press("Space settings");
  await app.waitFor("id:members");
  return app;
}

type App = Awaited<ReturnType<typeof settings>>;

/** The last request for a change, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;

test("it gets another name", async () => {
  const app = await settings();
  expect(app.enabled("role:button[Rename]")).toBe(false);
  await app.type("id:space-name", " in April");
  await app.press("role:button[Rename]");
  await app.waitFor("Settings of “Trip to Kyoto in April”");
  expect(app.shows("id:sidebar >> Trip to Kyoto in April")).toBe(true);
  expect(asked(app)).toEqual({ spaceId: "trip", title: "Trip to Kyoto in April" });
});

test("Bots are put in and taken out, but for the one that leads", async () => {
  const app = await settings();
  expect(app.shows("id:members >> General Bot")).toBe(false);
  await app.press("id:members >> Writer");
  await app.waitUntil(() => JSON.stringify(asked(app)) === JSON.stringify({ spaceId: "trip", botId: "writer" }));
  await app.waitUntil(() => app.enabled("id:members >> Researcher"));
  await app.press("id:members >> Researcher");
  await app.waitUntil(() => JSON.stringify(asked(app)) === JSON.stringify({ spaceId: "trip", botId: "researcher" }));
});

test("a folder is taken out after a question, and another device adds those of other spaces", async () => {
  const app = await settings(PHONE);
  expect(app.shows("role:button[Add folders]")).toBe(false);
  await app.press("role:button[Remove “Photos”]");
  await app.press("id:folder-question >> role:button[Remove]");
  await app.waitFor("role:button[Remove “Photos”]", { state: "gone" });
  expect(asked(app)).toEqual({ spaceId: "trip", folders: { folders: [{ id: "1" }] } });
  await app.press("role:button[Add “Colors”]");
  await app.waitFor("role:button[Remove “Colors”]");
  expect(asked(app)).toEqual({ spaceId: "trip", folders: { folders: [{ id: "1" }, { id: "3" }] } });
});

test("it is put away after a question, and opened again", async () => {
  const app = await settings();
  await app.press("role:button[Put this Space away]");
  await app.press("id:put-away-question >> role:button[Put away]");
  await app.waitFor("id:is-put-away");
  expect(app.shows("id:members")).toBe(false);
  expect(app.enabled("role:button[Add tools]")).toBe(false);
  await app.back();
  await app.waitFor("Nothing has been handed out here yet.");
  expect(app.shows("id:draft")).toBe(false);
  expect(app.shows("Put away (2)")).toBe(true);
  await app.press("role:button[Open it again]");
  await app.waitFor("id:draft");
  expect(app.shows("Put away (1)")).toBe(true);
  expect(asked(app)).toEqual({ spaceId: "trip", archived: false });
});

for (const [where, options] of [
  ["sidebar", WIDE],
  ["list", PHONE],
] as const) {
  test(`those that are put away fold in the ${where}`, async () => {
    const app = await open("./fake-new-space.tsx", options);
    if (options.platform === "ios") await app.nativeEvent("id:tabs", "change", 2);
    await app.waitFor("Put away (1)");
    expect(app.shows("The move")).toBe(false);
    await app.press("Put away (1)");
    await app.press("The move");
    await app.waitFor("id:is-put-away");
  });
}
