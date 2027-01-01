import { expect, open, test } from "nsh/test";

/** The app with link played by the test, which has no data folder for the real one. */
const opened = (options: Parameters<typeof open>[1] = {}, start: () => unknown = () => null) =>
  open("./App.tsx", { ...options, modules: { "xshell-link": { "Link.start": start } } });

for (const platform of ["macos", "windows", "linux", "ios", "android"] as const) {
  test(`the app opens on ${platform} and offers to join a server`, async () => {
    const app = await opened({ platform });
    await app.waitFor("DSH Shell");
    await app.waitFor("Pairing link");
    await app.waitFor("Built on DeepSeek Harness. Not an official DeepSeek product.");
  });
}

test("it speaks the person's language", async () => {
  const app = await opened({ locale: "zh-CN" });
  await app.waitFor("服务器");
  await app.waitFor("配对链接");
});

test("an app that can't start says so and offers nothing", async () => {
  const app = await opened({}, () => {
    throw new Error("Another host or client is running on this state folder");
  });
  await app.waitFor("Another host or client is running on this state folder");
  expect(app.shows("role:button[Join]")).toBe(false);
});
