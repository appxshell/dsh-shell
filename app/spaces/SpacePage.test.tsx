import { expect, open, test } from "nsh/test";

/** The conversation with the SuperAgent, which the app opens with. */
async function talk(options: Parameters<typeof open>[1] = {}) {
  const app = await open("./fake-talk.tsx", { platform: "macos", ...options });
  await app.waitFor("Is it far?");
  return app;
}

const say = async (app: Awaited<ReturnType<typeof talk>>, text: string) => {
  await app.type("id:draft", text);
  await app.press("role:button[Send]");
};

for (const platform of ["macos", "ios"] as const) {
  test(`on ${platform} the app opens with what was said`, async () => {
    const app = await talk({ platform });
    expect(app.shows("About two hours.")).toBe(true);
    expect(app.shows("SuperAgent")).toBe(true);
  });
}

test("what was said before comes as the person scrolls up", async () => {
  const app = await talk();
  await app.scroll("id:space", -4000);
  await app.scroll("id:space", -4000);
  await app.waitFor("Hi there");
  expect(app.shows("Good morning")).toBe(true);
  expect(app.shows("Note 0")).toBe(true);
});

test("what is said shows at once, and the answer as it comes", async () => {
  const app = await talk();
  await say(app, "Plan a trip");
  expect(app.shows("Plan a trip")).toBe(true);
  expect(app.value("id:draft")).toBe("");

  await app.waitFor("Working");
  await app.waitFor("Where to?");
  await app.waitFor("Where to, and when?");
  expect(app.shows("Where to?")).toBe(false);
  expect(app.count("text:Plan a trip")).toBe(1);
  await app.waitFor("id:status", { state: "gone" });
});

test("while it thinks of an answer, there is a place for it", async () => {
  const app = await talk();
  await say(app, "Plan a trip");
  await app.waitFor("id:theirs >> label:Working");
  await app.waitFor("Where to?");
  expect(app.shows("id:theirs >> label:Working")).toBe(false);
});

test("the return key sends", async () => {
  const app = await talk();
  await app.type("id:draft", "Thanks");
  await app.submit("id:draft");
  expect(app.shows("Thanks")).toBe(true);
  expect(app.value("id:draft")).toBe("");
});

test("what couldn't be sent says so, and goes out when it is pressed", async () => {
  const app = await talk();
  await say(app, "Lose this");
  await app.press("role:button[Not sent. Tap to retry]");
  await app.waitFor("role:button[Not sent. Tap to retry]", { state: "gone" });
  expect(app.count("text:Lose this")).toBe(1);
});

test("an answer that breaks off says why", async () => {
  const app = await talk();
  await say(app, "Break off");
  await app.waitFor("The answer broke off: no credit");
  expect(app.shows("Well")).toBe(false);
});

test("while dsh is away, what was said stays and nothing can be sent", async () => {
  const app = await talk();
  await say(app, "Go away");
  await app.waitFor("The computer is there, but its dsh doesn't answer. Trying again.");
  expect(app.shows("Is it far?")).toBe(true);
  expect(app.enabled("id:draft")).toBe(false);
  expect(app.enabled("role:button[Send]")).toBe(false);
});

test("a space in which nothing was said offers a first thing to say", async () => {
  const app = await talk();
  await app.press("role:tab[Spaces]");
  await app.press("Nothing yet");
  await app.press("role:button[What can you do for me?]");
  expect(app.value("id:draft")).toBe("What can you do for me?");
});

test("what passes between spaces says who wrote it, and from or to where", async () => {
  const app = await talk();
  await app.press("role:tab[/^Spaces/]");
  await app.press("Trip to Kyoto");
  await app.waitFor("When do they leave?");
  expect(app.shows("SuperAgent, from “Chat”")).toBe(true);
  expect(app.shows("General Bot, to “Chat”")).toBe(true);
});

/** In the space that the General Bot leads. */
async function inTrip() {
  const app = await talk();
  await app.press("role:tab[/^Spaces/]");
  await app.press("Trip to Kyoto");
  await app.waitFor("When do they leave?");
  return app;
}

test("after an @ a Bot can be picked, and answers itself", async () => {
  const app = await inTrip();
  await app.type("id:draft", "@");
  await app.waitFor("id:names");
  // What is said goes to the lead anyhow.
  expect(app.texts("id:names")).not.toContain("General Bot");
  expect(app.shows("id:names >> Nothing yet")).toBe(true);

  await app.type("id:draft", "wri");
  await app.waitFor("id:names >> Researcher", { state: "gone" });
  await app.press("id:names >> Writer");
  expect(app.value("id:draft")).toBe("@Writer ");
  expect(app.shows("id:names")).toBe(false);

  await say(app, "Shorter");
  await app.waitFor("I am on it");
  expect(app.shows("writer")).toBe(true);
});

test("what names another space is for the lead", async () => {
  const app = await inTrip();
  await say(app, "@Writer Tell @Nothing yet");
  await app.waitFor("I am on it");
  expect(app.shows("writer")).toBe(false);
});

test("names are picked with the keys too", async () => {
  const app = await inTrip();
  await app.type("id:draft", "Ask @");
  await app.waitFor("id:names");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.value("id:draft")).toBe("Ask @Writer ");
  await app.type("id:draft", "@");
  await app.waitFor("id:names");
  await app.keyboard.press("escape");
  await app.waitFor("id:names", { state: "gone" });
  expect(app.value("id:draft")).toBe("Ask @Writer @");
});
