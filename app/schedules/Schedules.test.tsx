import { expect, open, test } from "nsh/test";

const WIDE = { platform: "macos", width: 1180, height: 780 } as const;

async function scheduled() {
  const app = await open("./fake-schedules.tsx", WIDE);
  await app.press("Tasks");
  await app.press("Scheduled");
  await app.waitFor("Morning news");
  return app;
}

type App = Awaited<ReturnType<typeof scheduled>>;

/** The last request for a change, which the fake host shows. */
const asked = (app: App) => JSON.parse(app.texts().find((text) => text.startsWith("{")) ?? "null") as unknown;
const pick = async (app: App, field: string, option: string) => {
  await app.press(`id:${field}`);
  await app.press(`role:option[${option}]`);
};

test("what is done at set times is beside the tasks, in plain words, and what is over is folded", async () => {
  const app = await scheduled();
  const texts = app.texts().join("\n");
  expect(texts).toContain("Every day at 8:00 AM · Next: 1/4/27, 08:00 AM · Chat");
  expect(texts).toContain("Monday to Friday at 9:30 AM (Asia/Tokyo) · Paused · Trip to Kyoto");
  expect(texts).toContain("By a rule of its own · Next: 1/3/27, 12:00 PM · Trip to Kyoto");
  expect(app.shows("Call the hotel")).toBe(false);
  await app.press("Over: 1");
  await app.waitFor("Call the hotel");
  expect(app.texts().join("\n")).toContain("12/30/26, 10:00 AM · Last: 12/30/26, 10:00 AM · Trip to Kyoto");
});

test("one is paused and goes on again", async () => {
  const app = await scheduled();
  await app.press("role:switch[“Morning news” is on]");
  await app.waitFor("Every day at 8:00 AM · Paused · Chat");
  expect(asked(app)).toEqual({ method: "UpdateSchedule", scheduleId: "news", paused: true });
  await app.press("role:switch[“Look for trains” is on]");
  await app.waitFor("Monday to Friday at 9:30 AM (Asia/Tokyo) · Trip to Kyoto");
  expect(asked(app)).toEqual({ method: "UpdateSchedule", scheduleId: "trains", paused: false });
});

test("the person sets one up for a space", async () => {
  const app = await scheduled();
  await app.press("role:button[Schedule something]");
  const press = app.press("role:button[Save]");
  await expect(press).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.type("id:title", "Exercise");
  await app.type("id:instruction", "Give me ten words to learn");
  await pick(app, "space", "Trip to Kyoto");
  await pick(app, "repeat", "Every week");
  await app.press("id:weekdays >> Mon");
  await app.press("id:weekdays >> Sun");
  await app.waitFor("Sun, Tue, Wed, Thu, Fri at 8:00 AM");
  await app.press("role:button[Save]");
  await app.waitFor("Exercise");
  expect(asked(app)).toEqual({
    method: "CreateSchedule",
    spaceId: "trip",
    title: "Exercise",
    instruction: "Give me ten words to learn",
    timing: { repeat: "REPEAT_WEEKLY", time: "08:00", weekdays: [2, 3, 4, 5, 7], timeZone: "UTC" },
  });
});

test("one is changed, done at once and deleted", async () => {
  const app = await scheduled();
  await app.press("Morning news");
  expect(app.value("id:title")).toBe("Morning news");
  await app.type("id:title", " and weather");
  await app.press("role:button[Save]");
  await app.waitFor("Morning news and weather");
  // Its time is the same, so nothing is said of it.
  expect(asked(app)).toEqual({
    method: "UpdateSchedule",
    scheduleId: "news",
    title: "Morning news and weather",
    instruction: "Tell me the news in five lines",
  });

  await app.press("Morning news and weather");
  await pick(app, "repeat", "Every month");
  await pick(app, "day", "On day 15");
  await app.waitFor("Every month on day 15 at 8:00 AM");
  await app.press("role:button[Save]");
  await app.waitFor("Every month on day 15 at 8:00 AM · Next: 1/4/27, 08:00 AM · Chat");

  await app.press("Watch the fares");
  await app.press("role:button[Delete]");
  await app.waitFor("Watch the fares", { state: "gone" });
  expect(asked(app)).toEqual({ method: "DeleteSchedule", scheduleId: "fares" });

  await app.press("Morning news and weather");
  await app.press("role:button[Do it now]");
  // Where it is done.
  await app.waitFor("Scheduled by you");
  expect(app.shows("Tell me the news in five lines")).toBe(true);
  expect(asked(app)).toEqual({ method: "RunSchedule", scheduleId: "news" });
});

test("a rule that the form has no words for stays as it is", async () => {
  const app = await scheduled();
  await app.press("Watch the fares");
  await app.type("id:instruction", " below 100");
  await app.press("role:button[Save]");
  await app.waitFor("role:button[Schedule something]");
  expect(asked(app)).toEqual({
    method: "UpdateSchedule",
    scheduleId: "fares",
    title: "Watch the fares",
    instruction: "Say when one falls below 100",
  });
});

test("what was typed stays when the time has passed already", async () => {
  const app = await scheduled();
  await app.press("role:button[Schedule something]");
  await app.type("id:title", "Call the hotel");
  await app.type("id:instruction", "Remind me to call");
  await pick(app, "repeat", "Once");
  await app.press("role:button[Save]");
  await app.waitFor("That time has passed. Pick one that is still to come.");
  expect(app.value("id:title")).toBe("Call the hotel");
});

test("a space shows its own, and adds to them", async () => {
  const app = await open("./fake-schedules.tsx", WIDE);
  await app.press("Trip to Kyoto");
  await app.waitFor("Look for trains");
  expect(app.shows("Morning news")).toBe(false);
  await app.press("role:button[Schedule something]");
  await app.type("id:title", "Pack");
  await app.type("id:instruction", "Tell me what to pack");
  await app.press("role:button[Save]");
  await app.waitFor("Pack");
  expect(asked(app)).toMatchObject({ spaceId: "trip" });
});
