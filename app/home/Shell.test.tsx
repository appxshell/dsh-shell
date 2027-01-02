import { expect, open, test } from "nsh/test";

const WIDE = { platform: "macos", width: 1180, height: 780 } as const;
const MIDDLE = { platform: "macos", width: 900, height: 700 } as const;
const NARROW = { platform: "macos", width: 400, height: 800 } as const;
const PHONE = { platform: "ios" } as const;

const opened = async (options: Parameters<typeof open>[1]) => {
  const app = await open("./fake-places.tsx", options);
  await app.waitFor("id:draft");
  return app;
};
type App = Awaited<ReturnType<typeof opened>>;

const isSelected = (app: App, selector: string) => app.accessibility(selector)?.selected === true;
/** The name of a row in the sidebar or of a tab, whatever marks it has. */
const row = (name: string) => `id:sidebar >> role:button[/^${name}/]`;
const tab = (name: string) => `role:tab[/^${name}/]`;

test("a wide window has the places in a sidebar, and opens in the conversation with the SuperAgent", async () => {
  const app = await opened(WIDE);
  await app.waitFor("Hello from default");
  expect(isSelected(app, row("Chat"))).toBe(true);
  expect(app.shows("id:tabs")).toBe(false);

  await app.press(row("Tasks"));
  await app.waitFor("Book the hotel");
  expect(isSelected(app, row("Tasks"))).toBe(true);
  expect(isSelected(app, row("Chat"))).toBe(false);

  await app.press(row("Deliverables"));
  await app.press("plan.md");
  await app.waitFor("id:deliverable");

  await app.press(row("Trip to Kyoto"));
  await app.waitFor("Hello from trip");
  // The sidebar is the way to the others.
  expect(app.shows("role:button[Back]")).toBe(false);

  // A place is as it was left, and a second press goes to its first page.
  await app.press(row("Deliverables"));
  await app.waitFor("id:deliverable");
  await app.press(row("Deliverables"));
  await app.waitFor("id:deliverable", { state: "gone" });
});

test("beside a space is what is done in it and what it came to, unless the person wants the room", async () => {
  const app = await opened(WIDE);
  await app.press(row("Trip to Kyoto"));
  await app.waitFor("id:panel >> plan.md");
  expect(app.shows("id:panel >> Book the hotel")).toBe(true);
  expect(app.shows("id:panel >> Visa rules")).toBe(false);
  await app.press("role:button[About this Space]");
  await app.waitFor("id:panel", { state: "gone" });
  await app.press("role:button[About this Space]");
  await app.press("id:panel >> plan.md");
  await app.waitFor("id:deliverable");
  // Only a conversation has it.
  expect(app.shows("id:panel")).toBe(false);
  await app.press("role:button[Back]");
  await app.waitFor("id:panel");
});

test("where there is no room beside it, the same is on a page of its own", async () => {
  const app = await opened(MIDDLE);
  expect(app.shows("id:sidebar")).toBe(true);
  expect(app.shows("id:panel")).toBe(false);
  await app.press("role:button[About this Space]");
  await app.waitFor("id:about-space >> Visa rules");
  await app.press("role:button[Back]");
  await app.waitFor("id:draft");
});

test("a narrow window has the places in tabs", async () => {
  const app = await opened(NARROW);
  expect(app.shows("id:sidebar")).toBe(false);
  expect(isSelected(app, tab("Chat"))).toBe(true);

  await app.press(tab("Spaces"));
  // The conversation with the SuperAgent has a tab of its own.
  await app.waitFor("id:spaces >> Shop");
  expect(app.shows("id:spaces >> Chat")).toBe(false);
  await app.press("Shop");
  await app.waitFor("Hello from shop");
  // A page over another has the whole window, and a way back.
  expect(app.shows("id:tabs")).toBe(false);
  await app.press("role:button[Back]");
  await app.waitFor("id:spaces");

  await app.press(tab("Deliverables"));
  await app.waitFor("plan.md");
});

test("a phone has the system's own tabs", async () => {
  const app = await opened(PHONE);
  const tabs = () => app.nativeProps("id:tabs")?.props as { selectedIndex: number; items: { title: string }[] };
  await app.nativeEvent("id:tabs", "change", 1);
  await app.waitFor("Book the hotel");
  expect(JSON.stringify(tabs())).toContain("Deliverables");
  await app.nativeEvent("id:tabs", "change", 2);
  await app.press("Shop");
  await app.waitFor("Hello from shop");
  expect(app.shows("id:tabs")).toBe(false);
  await app.back();
  await app.waitFor("id:tabs");
});

test("nothing is lost when the window changes its width", async () => {
  const app = await opened(WIDE);
  await app.press(row("Shop"));
  await app.type("id:draft", "Half a tho");
  await app.setViewport(400, 800);
  await app.waitFor("Hello from shop");
  expect(app.value("id:draft")).toBe("Half a tho");
  await app.press("role:button[Back]");
  await app.waitFor("id:tabs");
  await app.press(tab("Chat"));
  await app.setViewport(1180, 780);
  await app.waitFor("Hello from default");
  expect(app.value("id:draft")).toBe("");
  await app.press(row("Shop"));
  expect(app.value("id:draft")).toBe("Half a tho");
});

for (const [name, options, trip] of [
  ["sidebar", WIDE, row("Trip to Kyoto")],
  ["list", NARROW, "id:spaces >> role:button[/^Trip to Kyoto/]"],
] as const) {
  test(`in the ${name} a space says that something is new or waits, until the person has looked`, async () => {
    const app = await opened(options);
    if (options === NARROW) await app.press(tab("Spaces"));
    await app.waitUntil(() => app.accessibility(trip)?.name === "Trip to Kyoto, New, Needs you");
    await app.press(trip);
    await app.waitFor("The hotel has a room");
    if (options === NARROW) await app.press("role:button[Back]");
    await app.waitUntil(() => app.accessibility(trip)?.name === "Trip to Kyoto, Needs you");
  });
}

test("what came while the app was closed is new too", async () => {
  const seen = JSON.stringify({ default: "first-default", trip: "first-trip", shop: "before" });
  const app = await opened({ ...WIDE, storage: { "seen:fake": seen } });
  await app.waitUntil(() => app.accessibility(row("Shop"))?.name === "Shop, New");
  expect(app.accessibility(row("Chat"))?.name).toBe("Chat");
});

test("the number of tasks that wait is on their place", async () => {
  const wide = await opened(WIDE);
  await wide.waitUntil(() => wide.accessibility(row("Tasks"))?.name === "Tasks, Needs you: 1");
  const narrow = await opened(NARROW);
  await narrow.waitUntil(() => narrow.accessibility(tab("Tasks"))?.name === "Tasks, Needs you: 1");
});

test("the settings lie over where the person is, and go when they go elsewhere", async () => {
  const wide = await opened(WIDE);
  expect(wide.shows("Home computer · Ready")).toBe(true);
  await wide.press(row("Tasks"));
  await wide.press("id:settings");
  await wide.waitFor("My computers");
  expect(isSelected(wide, "id:settings") && !isSelected(wide, row("Tasks"))).toBe(true);
  await wide.press("role:button[Connect another computer]");
  await wide.waitFor("role:button[Paste the pairing code]");
  await wide.press(row("Chat"));
  await wide.waitFor("id:draft");
  await wide.press(row("Tasks"));
  await wide.waitFor("Book the hotel");

  const narrow = await opened(NARROW);
  await narrow.press("role:button[Settings]");
  await narrow.waitFor("My computers");
  expect(narrow.shows("id:tabs")).toBe(false);
  await narrow.press("role:button[Back]");
  await narrow.waitFor("id:draft");
});

test("the keyboard goes everywhere", async () => {
  const app = await opened(WIDE);
  // Without a press the person can write.
  await app.keyboard.press("h");
  await app.keyboard.press("i");
  expect(app.value("id:draft")).toBe("hi");
  await app.keyboard.press("mod+2");
  await app.waitFor("id:tasks");
  await app.keyboard.press("mod+3");
  await app.waitFor("id:deliverables");
  await app.keyboard.press("mod+,");
  await app.waitFor("My computers");
  await app.keyboard.press("escape");
  await app.waitFor("id:deliverables");
  await app.keyboard.press("mod+1");
  await app.waitFor("id:draft");
});

for (const [name, options] of [
  ["wide", WIDE],
  ["narrow", NARROW],
  ["phone", PHONE],
] as const) {
  test(`when dsh is gone, one line says so on every page (${name})`, async () => {
    const app = await opened({ ...options, storage: { gone: "yes" } });
    await app.waitFor("id:host-line");
    const words = "The computer is there, but its dsh doesn't answer. Trying again.";
    expect(app.count(`text:${words}`)).toBe(1);
    expect(app.enabled("id:draft")).toBe(false);
    // What was read stays.
    expect(app.shows("Hello from default")).toBe(true);
    await app.press("role:button[About this Space]");
    if (options === WIDE) await app.press(row("Tasks"));
    await app.waitFor("Visa rules");
    expect(app.count(`text:${words}`)).toBe(1);
  });
}

test("each place says what comes there while nothing is", async () => {
  const app = await opened({ ...NARROW, storage: { empty: "yes" } });
  await app.waitFor("What can I do for you?");
  await app.press("Help me prepare an outline for a meeting");
  expect(app.value("id:draft")).toBe("Help me prepare an outline for a meeting");
  // There is nothing about it yet either.
  expect(app.shows("role:button[About this Space]")).toBe(false);

  await app.press(tab("Spaces"));
  await app.waitFor("No Spaces yet");
  await app.press(tab("Deliverables"));
  await app.waitFor("No deliverables yet");
  await app.press(tab("Tasks"));
  await app.waitFor("No tasks yet");
  await app.press("role:button[Ask for something]");
  await app.waitFor("id:draft");
});

test("a task opens its story, and that leads to the space that it is from", async () => {
  const app = await opened(NARROW);
  await app.press(tab("Tasks"));
  await app.press("Book the hotel");
  await app.press("role:button[Go to the Space]");
  await app.waitFor("Hello from trip");
});

test("the tasks can be narrowed to what waits, and to a space", async () => {
  const app = await opened(WIDE);
  await app.press(row("Tasks"));
  await app.waitFor("Visa rules");
  expect(app.shows("Plan the route")).toBe(false);
  await app.press("Ended: 1");
  await app.waitFor("Plan the route");
  await app.press("Needs you: 1");
  await app.waitFor("Visa rules", { state: "gone" });
  expect(app.shows("Book the hotel")).toBe(true);
  await app.press("role:button[All]");
  await app.press("label:Space");
  await app.press("text:Chat >> nth=1");
  await app.waitFor("Book the hotel", { state: "gone" });
  expect(app.shows("Visa rules")).toBe(true);
});
