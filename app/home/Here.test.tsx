import { expect, open, test } from "nsh/test";

test("it says what is missing, and shows what dsh has once nothing is", async () => {
  const app = await open("./fake-here.tsx");
  await app.waitFor("dsh has no model to ask yet.");
  expect(app.shows("Chat")).toBe(false);

  await app.press("Give it a key");
  await app.waitFor("Chat");
  expect(app.shows("id:status")).toBe(false);

  await app.press("Stop dsh");
  await app.waitFor("dsh doesn't answer. Trying again.");
  // What was read stays.
  expect(app.shows("Chat")).toBe(true);
});

test("it shows a code until a device has used it", async () => {
  const app = await open("./fake-here.tsx");
  // There is nothing for a device to do here before.
  expect(app.shows("role:button[Add a device]")).toBe(false);
  await app.press("Give it a key");
  await app.press("role:button[Add a device]");
  await app.waitFor("link1code");
  expect(app.shows("id:qr-code")).toBe(true);
  expect(app.shows("No relay is connected, so only a device on the same network can use it.")).toBe(true);

  await app.press("role:button[Cancel]");
  await app.waitFor("link1code", { state: "gone" });

  await app.press("role:button[Add a device]");
  await app.waitFor("link1code");
  await app.press("role:button[Pair]");
  await app.waitFor("My iPhone has paired");
  expect(app.shows("link1code")).toBe(false);
});
