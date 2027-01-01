import { expect, open, test } from "nsh/test";

test("it shows what the server has, follows changes, and says when dsh is gone until it is back", async () => {
  const app = await open("./fake-server.tsx");

  // What waits for the person comes first, though it changed the longest ago.
  await app.waitFor("Which date");
  const top = (title: string) => app.layout(`text:${title}`)?.y ?? Number.NaN;
  expect(top("Which date")).toBeLessThan(top("Visa rules"));
  expect(top("Visa rules")).toBeLessThan(top("Packing list"));
  expect(app.shows("Chat")).toBe(true);
  expect(app.shows("Working")).toBe(true);
  expect(app.shows("Needs you")).toBe(true);

  await app.waitFor("Working", { state: "gone" });
  await app.waitFor("Garden");
  expect(app.shows("id:trouble")).toBe(false);

  await app.waitFor("The server is there, but it can't reach dsh. Trying again.");
  // What was read stays meanwhile.
  expect(app.shows("Garden")).toBe(true);

  await app.waitFor("id:trouble", { state: "gone" });
  expect(app.shows("Garden")).toBe(false);
});
