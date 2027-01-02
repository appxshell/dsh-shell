import { expect, open, test } from "nsh/test";

/** All that is remembered, opened from the settings. */
async function memories() {
  const app = await open("./fake-memory.tsx", { platform: "macos" });
  await app.press("role:button[Settings]");
  await app.press("What your agents have noted, for you to read, correct and delete");
  await app.waitFor("Likes trains more than planes");
  return app;
}

type App = Awaited<ReturnType<typeof memories>>;

/** The last request for a change, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;

test("what the SuperAgent knows about the person can be corrected, added to and deleted", async () => {
  const app = await memories();
  await app.press("Likes trains more than planes");
  expect(app.value("id:text")).toBe("Likes trains more than planes");
  await app.type("id:text", ", at night");
  await app.press("role:button[Save]");
  await app.waitFor("Likes trains more than planes, at night");
  expect(asked(app)).toEqual({
    card: "superagent",
    entryId: "id of Likes trains more than planes",
    text: "Likes trains more than planes, at night",
  });

  await app.press("id:about-you >> role:button[Add an entry]");
  await app.type("id:text", "Lives in Graz");
  await app.press("role:button[Save]");
  await app.waitFor("Lives in Graz");
  expect(asked(app)).toEqual({ card: "superagent", text: "Lives in Graz" });

  await app.press("Call them Aning");
  await app.press("role:button[Delete]");
  await app.waitFor("Call them Aning", { state: "gone" });
  expect(asked(app)).toEqual({ card: "superagent", entryIds: ["id of Call them Aning"] });
});

test("what a Bot has learned and the notes of a Space are there too", async () => {
  const app = await memories();
  await app.press("What Writer has learned");
  await app.waitFor("Short letters go down well");
  await app.press("role:button[Back]");
  await app.press("Notes of “Trip to Kyoto”");
  await app.press("role:button[Delete all]");
  await app.waitFor("Entries: 2. They can't be brought back.");
  await app.press("id:clear-question >> role:button[Delete all]");
  await app.waitFor("Nothing yet. They come with the work, or you add them.");
  expect(asked(app)).toEqual({
    card: "space/trip",
    entryIds: ["id of Leaving on April 4", "id of Kyoto first, then Nara"],
  });
});

test("a Space has its notes beside the conversation", async () => {
  const app = await open("./fake-memory.tsx", { platform: "macos", width: 1180, height: 780 });
  await app.press("Trip to Kyoto");
  await app.press("What was decided here, and how far it is");
  await app.waitFor("Kyoto first, then Nara");
});
