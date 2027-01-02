import { expect, open, test } from "nsh/test";

const WIDE = { platform: "macos", width: 1180, height: 780 } as const;
const MIDDLE = { platform: "macos", width: 900, height: 700 } as const;
const PHONE = { platform: "ios", width: 390, height: 844 } as const;

/** In the conversation with the SuperAgent. */
const inChat = async (options: Parameters<typeof open>[1] = MIDDLE) => {
  const app = await open("./fake-tasks.tsx", options);
  await app.waitFor("id:task-card");
  return app;
};

/** The story of a task, opened from its card. */
const opened = async (title: string, options: Parameters<typeof open>[1] = MIDDLE) => {
  const app = await inChat(options);
  await app.press(`id:task-card >> ${title}`);
  await app.waitFor("id:task >> id:story");
  return app;
};
type App = Awaited<ReturnType<typeof opened>>;

const state = (app: App) => app.texts("id:state").join("");
const sayIn = async (app: App, text: string) => {
  await app.type("id:task >> id:draft", text);
  await app.press("id:task >> role:button[Send]");
};

for (const [name, options] of [
  ["a desktop", MIDDLE],
  ["a phone", PHONE],
] as const) {
  test(`on ${name} a task is a card in its space, which opens its story`, async () => {
    const app = await inChat(options);
    // Who is on it, and what they are at.
    expect(app.texts("id:task-card").join("\n")).toContain("Researcher · Reading a web page: mofa.go.jp/visa");
    await app.press("id:task-card >> Night trains");
    await app.waitFor("id:result");
    expect(state(app)).toBe("Finished");
    expect(app.texts("id:result").join("\n")).toContain("two");
    await app.back();
    await app.waitFor("id:task-card");
  });
}

test("in a wide window the story is beside the conversation, and can be closed", async () => {
  const app = await opened("Visa rules for Tokyo", WIDE);
  expect(app.shows("id:beside >> id:task")).toBe(true);
  expect(app.shows("Help me plan a trip to Tokyo")).toBe(true);
  await app.press("id:task-card >> Night trains");
  await app.waitFor("id:beside >> id:result");
  await app.press("id:beside >> role:button[Close]");
  await app.waitFor("id:beside", { state: "gone" });
  expect(app.shows("id:panel")).toBe(true);
});

test("what was handed on is one line, which opens to all that was said with it", async () => {
  const app = await inChat();
  expect(app.shows("SuperAgent handed this to Researcher: Night trains")).toBe(true);
  expect(app.shows("Find out when they leave.")).toBe(false);
  await app.press("Researcher came back to SuperAgent with a result");
  await app.waitFor("Two of them, at nine and ten.");
  await app.press("Researcher came back to SuperAgent with a result");
  await app.waitFor("Two of them, at nine and ten.", { state: "gone" });
});

test("a task is stopped after a question, and then can't be stopped again", async () => {
  const app = await opened("Visa rules for Tokyo");
  expect(state(app)).toBe("Working");
  expect(app.shows("id:doing >> Reading a web page: mofa.go.jp/visa")).toBe(true);
  await app.press("role:button[Stop]");
  await app.waitFor("Researcher stops at once. What has been made so far stays, but may be unfinished.");
  await app.press("role:button[Keep going]");
  expect(state(app)).toBe("Working");
  await app.press("role:button[Stop]");
  await app.press("id:stop-question >> role:button[Stop]");
  await app.waitFor("id:doing", { state: "gone" });
  expect(state(app)).toBe("Stopped");
  expect(app.shows("role:button[Stop]")).toBe(false);
});

test("one that ends while the person is asked just shows its end", async () => {
  const app = await inChat();
  await app.press("role:button[/^Tasks/]");
  await app.press("Flights");
  await app.waitFor("id:task >> id:story");
  await app.press("role:button[Stop]");
  await app.press("id:stop-question >> role:button[Stop]");
  await app.waitFor("id:stop-question", { state: "gone" });
  expect(state(app)).toBe("Finished");
});

test("the person talks to the Bot at work, and it answers there", async () => {
  const app = await opened("Visa rules for Tokyo");
  await sayIn(app, "Only for tourists");
  await app.waitFor("Will do: Only for tourists");
  expect(app.texts("id:story >> id:mine")).toEqual(["Only for tourists"]);
  // It isn't said in the space.
  await app.press("role:button[Back]");
  await app.waitFor("id:task-card");
  expect(app.shows("Only for tourists")).toBe(false);
});

test("what couldn't be sent stays, and is sent again", async () => {
  const app = await opened("Visa rules for Tokyo");
  await sayIn(app, "Lose this");
  await app.press("Not sent. Tap to retry");
  await app.waitFor("Will do: Lose this");
  expect(app.texts("id:story >> id:mine")).toEqual(["Lose this"]);
});

test("after the end the same Bot goes on, and the page with it", async () => {
  const app = await opened("Night trains");
  expect(app.shows("label:Have Researcher go on from here")).toBe(true);
  await sayIn(app, "And back?");
  await app.waitFor("Will do: And back?");
  expect(state(app)).toBe("Working");
  expect(app.shows("id:result")).toBe(false);
});

test("the way to the space begins what the person says there", async () => {
  const app = await opened("Visa rules for Tokyo");
  await app.press("role:button[Go to Chat]");
  await app.waitFor("id:space >> id:draft");
  expect(app.value("id:space >> id:draft")).toBe("About the task “Visa rules for Tokyo”: ");
});

test("one that failed says why", async () => {
  const app = await inChat();
  await app.press("role:button[/^Tasks/]");
  await app.press("text:/^Ended/");
  await app.press("Hotels near the station");
  await app.waitFor("It failed: no credit");
});
