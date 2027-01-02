import { expect, open, test } from "nsh/test";

test("the line on what the lead is doing opens all that it did, the latest first", async () => {
  const app = await open("../tasks/fake-tasks.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitFor("Searching the web: cherry blossom");
  await app.press("id:status");
  await app.waitFor("id:activity >> id:step");
  expect(app.texts("id:now").join("")).toBe("Searching the web: cherry blossom");
  const steps = app.texts("id:step").map((text) => text.replaceAll("\n", " "));
  expect(steps[0]).toContain("Wrote to Trip to Kyoto");
  expect(steps[1]).toContain("Heard back from Researcher");
  expect(steps[3]).toContain("didn't work");
  expect(steps[4]).toContain("You allowed it once");
  expect(steps[4]).toContain("Running a command: Write the sign");
});

test("in a wide window it is beside the conversation", async () => {
  const app = await open("../tasks/fake-tasks.tsx", { platform: "macos", width: 1180, height: 780 });
  await app.waitFor("id:status");
  await app.press("id:status");
  await app.waitFor("id:beside >> id:activity >> id:step");
  expect(app.shows("id:space >> id:draft")).toBe(true);
});

test("a space in which nothing was done says so", async () => {
  const app = await open("../tasks/fake-tasks.tsx", { platform: "macos", width: 1180, height: 780 });
  await app.press("role:button[/^Trip to Kyoto/]");
  await app.press("id:panel >> Activity");
  await app.waitFor("Nothing done yet");
});
