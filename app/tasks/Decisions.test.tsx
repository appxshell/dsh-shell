import { expect, open, test } from "nsh/test";

/** In the space with the SuperAgent, where only the first of the tasks is. */
const inSpace = async (options: Parameters<typeof open>[1] = {}) => {
  const app = await open("./fake-decisions.tsx", { platform: "macos", ...options });
  await app.waitFor("Open the shop, please");
  await app.waitFor("Which day?");
  return app;
};

/** On the list of all tasks. */
const opened = async () => {
  const app = await inSpace();
  await app.press("role:tab[/^Tasks/]");
  await app.waitFor("Write the sign");
  return app;
};

/** What the host has heard, as the title of a task that has ended. */
const heard = async (app: Awaited<ReturnType<typeof inSpace>>, what: string) => {
  await app.press("role:tab[/^Tasks/]");
  await app.waitFor("text:/^Ended/");
  await app.press("text:/^Ended/");
  await app.waitFor(`Heard ${what}`);
};

/** On the last of the three cards. */
const ANSWER_NAME = "id:decision >> nth=2 >> role:button[Answer]";

for (const platform of ["macos", "ios"] as const) {
  test(`on ${platform} questions are answered in the space they are about`, async () => {
    const app = await inSpace({ platform });
    expect(app.shows("Something at the end of this page waits for your decision")).toBe(true);
    expect(app.shows("The sign goes outside")).toBe(false);
    // It waits, and isn't thinking of something to say.
    expect(app.shows("label:Working")).toBe(false);
    expect(app.enabled("role:button[Answer]")).toBe(false);
    await app.press("Saturday");
    await app.press("Neighbours");
    await app.press("Friends");
    await app.press("role:button[Answer]");
    await app.waitFor("id:decision", { state: "gone" });
    // It stays as something that was said.
    await app.waitFor("Neighbours, Friends");
    expect(app.texts("id:settled")).toEqual(["Which day?Saturday", "Who comes?Neighbours, Friends"]);
  });
}

test("the host hears which options were picked", async () => {
  const app = await inSpace();
  await app.press("Saturday");
  await app.press("Neighbours");
  await app.press("Friends");
  await app.press("role:button[Answer]");
  await app.waitFor("id:decision", { state: "gone" });
  await heard(app, "one/day Saturday, one/who Neighbours Friends");
});

test("the person's own words take the place of an option, or stand beside several", async () => {
  const app = await inSpace();
  await app.press("Monday");
  await app.type("label:Which day? Or say it in your own words", "Sunday");
  await app.press("Friends");
  await app.type("label:Who comes? Or say it in your own words", "the baker");
  await app.press("role:button[Answer]");
  await app.waitFor("id:decision", { state: "gone" });
  await heard(app, "one/day Sunday, one/who Friends the baker");
});

test("questions can be skipped", async () => {
  const app = await inSpace();
  await app.press("role:button[Skip]");
  await app.waitFor("id:decision", { state: "gone" });
  await app.waitFor("Skipped");
  await heard(app, "one/day");
});

for (const [button, verdict] of [
  ["Allow this once", "ALLOWED"],
  ["Don't allow", "REFUSED"],
] as const) {
  test(`on the list of tasks, an action says in plain words what it would do: ${button}`, async () => {
    const app = await opened();
    expect(app.shows("Write the sign")).toBe(true);
    expect(app.shows("Why: The sign goes outside")).toBe(true);
    expect(app.shows("If you allow it, it can read, change or delete anything on the computer where dsh runs.")).toBe(
      true,
    );
    expect(app.shows("echo open > ../sign.txt")).toBe(true);
    // What a tool is called, and what it calls what it is given, isn't for everyone.
    const details = () => app.texts().find((text) => text.includes("bash\n"));
    expect(details()).toBeUndefined();
    await app.press("All the details");
    expect(details()).toContain("timeoutMs: 5000");
    expect(details()).toContain("reason: escalate sandbox to danger-full-access: The sign goes outside");
    await app.press(`role:button[${button}]`);
    await app.waitFor("Why: The sign goes outside", { state: "gone" });
    await heard(app, `two ${verdict}`);
  });
}

test("an answer that couldn't be sent stays, says so, and can be sent again", async () => {
  const app = await opened();
  await app.type("label:What is it called? Your answer", "Lose this");
  const send = () => app.press(ANSWER_NAME);
  await send();
  await app.waitFor("Not sent. Try again.");
  await send();
  await heard(app, "three Lose this");
});

test("one that another device has answered meanwhile just goes", async () => {
  const app = await opened();
  await app.type("label:What is it called? Your answer", "Late");
  await app.press(ANSWER_NAME);
  await app.waitFor("What is it called?", { state: "gone" });
  expect(app.shows("Not sent. Try again.")).toBe(false);
});
