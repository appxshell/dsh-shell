import { expect, open, test } from "nsh/test";

const start = async (options: Parameters<typeof open>[1] = {}) => {
  const app = await open("./fake-deliverables.tsx", { platform: "macos", ...options });
  // On a phone the system has the tabs.
  if (options?.platform === "ios") await app.nativeEvent("id:tabs", "change", 3);
  else await app.press("role:tab[Deliverables]");
  await app.waitFor("sign.md");
  return app;
};

/** One of the files, opened from the list. */
const opened = async (name: string, options: Parameters<typeof open>[1] = {}) => {
  const app = await start(options);
  await app.press(name);
  await app.waitFor("id:deliverable");
  return app;
};

for (const platform of ["macos", "ios"] as const) {
  test(`on ${platform} a document opens in its latest version, and in the one before`, async () => {
    const app = await start({ platform });
    await app.press("sign.md");
    await app.waitFor("From nine, except Sundays 周日休息");
    expect(app.shows("This is sign 2")).toBe(true);
    expect(app.shows("Chat · From “Make the sign”")).toBe(true);

    await app.press("id:version");
    // The rest of it is a time, which depends on where this runs.
    await app.press(app.texts().find((text) => text.startsWith("Version 1")) ?? "");
    await app.waitFor("From ten, every day");
    expect(app.shows("From nine, except Sundays 周日休息")).toBe(false);
  });
}

test("the newest come first, and can be narrowed to a space and a kind", async () => {
  const app = await start();
  const top = (title: string) => app.layout(`text:${title}`)?.y ?? Number.NaN;
  expect(top("sign.md")).toBeLessThan(top("plan.docx"));
  expect(top("plan.docx")).toBeLessThan(top("trip.html"));
  expect(top("trip.html")).toBeLessThan(top("shop.PNG"));

  await app.press("label:Kind");
  await app.press("Images");
  await app.waitFor("sign.md", { state: "gone" });
  expect(app.shows("shop.PNG")).toBe(true);

  await app.press("label:Space");
  await app.press("Trip to Kyoto");
  await app.waitFor("Nothing like that yet.");
});

test("a document that the host draws shows all its pages", async () => {
  const app = await opened("plan.docx");
  await app.waitFor("label:Page 1 of 3");
  await app.waitFor("label:Page 3 of 3");
});

test("a page of the web and an image show", async () => {
  const app = await opened("trip.html");
  await app.waitFor("id:web");
  await app.press("role:button[Back]");
  await app.press("shop.PNG");
  await app.waitFor("id:image");
});

test("what couldn't be read says why, and is read again", async () => {
  const app = await opened("slow.txt");
  await app.waitFor("The computer is there, but its dsh doesn't answer. Trying again.");
  await app.press("role:button[Try again]");
  await app.waitFor("It takes two attempts to read");
});

test("a file that can't be shown says so", async () => {
  const app = await opened("parts.zip");
  await app.waitFor("This file can't be shown here.");
});

test("asking for changes goes back to the space, with what it is about", async () => {
  const app = await opened("sign.md");
  await app.press("role:button[Ask for changes]");
  await app.waitFor("id:draft");
  expect(app.value("id:draft")).toBe("About “sign.md”, version 2: ");
  // The deliverable is where the person left it.
  await app.press("role:tab[Deliverables]");
  await app.waitFor("id:deliverable");
});

test("what is handed over in a space opens from there, in that version", async () => {
  const app = await start();
  await app.press("role:tab[Chat]");
  await app.waitFor("SuperAgent made this for you");
  await app.press("id:handed-over >> sign.md");
  await app.waitFor("From ten, every day");
});
