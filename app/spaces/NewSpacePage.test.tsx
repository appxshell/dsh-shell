import { expect, open, test } from "nsh/test";

async function newSpace(options: Parameters<typeof open>[1] = {}) {
  const app = await open("./fake-new-space.tsx", { platform: "macos", ...options });
  await app.waitFor("Trip to Kyoto");
  await app.press("role:button[New Space]");
  await app.waitFor("id:purpose");
  return app;
}

type App = Awaited<ReturnType<typeof newSpace>>;

/** The last request for a new Space, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;

async function fillIn(app: App, name = "The shop") {
  await app.type("id:name", name);
  await app.type("id:purpose", "Open it on Saturday");
}

for (const platform of ["macos", "ios"] as const) {
  test(`on ${platform} a name and what it is for are enough, and the space opens`, async () => {
    const app = await newSpace({ platform });
    expect(app.enabled("role:button[Create]")).toBe(false);
    await fillIn(app);
    await app.press("role:button[Create]");
    await app.waitFor("id:draft");
    expect(app.shows("The shop")).toBe(true);
    expect(asked(app)).toEqual({ title: "The shop", purpose: "Open it on Saturday", leadBotId: "general" });
    await app.back();
    await app.waitFor("role:button[New Space]");
  });
}

test("the person picks who leads, and who is there from the start", async () => {
  const app = await newSpace();
  await fillIn(app);
  await app.press("Who works on it, and in which folders");
  await app.press("id:members >> Writer");
  await app.press("id:members >> Researcher");
  // Who leads is no member.
  await app.press("id:lead >> Writer");
  expect(app.shows("id:members >> Writer")).toBe(false);
  expect(app.shows("id:members >> General Bot")).toBe(true);
  await app.press("role:button[Create]");
  await app.waitFor("id:draft");
  expect(asked(app)).toMatchObject({ leadBotId: "writer", memberBotIds: ["researcher"] });
});

test("another device picks only folders that a space has, by their names", async () => {
  const app = await newSpace({ platform: "ios" });
  await fillIn(app);
  await app.press("Who works on it, and in which folders");
  expect(app.shows("role:button[Add folders]")).toBe(false);
  await app.press("id:folders >> Photos");
  await app.press("role:button[Create]");
  await app.waitFor("id:draft");
  expect(asked(app)).toMatchObject({ folders: [{ id: "2" }] });
});

test("what was typed stays when it can't be made", async () => {
  const app = await newSpace();
  await fillIn(app, "Broken");
  await app.press("role:button[Create]");
  await app.waitFor("One of the folders isn't there any more. Take it out, or pick another.");
  expect(app.value("id:purpose")).toBe("Open it on Saturday");
  expect(app.enabled("role:button[Create]")).toBe(true);
});

test("the settings say who works there, and in which folders", async () => {
  const app = await open("./fake-new-space.tsx", { platform: "macos" });
  await app.press("Trip to Kyoto");
  await app.press("role:button[Settings]");
  await app.waitFor("Led by General Bot");
  expect(app.shows("With Researcher")).toBe(true);
  expect(app.shows("Works in: Travel, Photos")).toBe(true);
});
