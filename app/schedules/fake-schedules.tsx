// A host in the app's own process whose spaces do things at set times, for the tests of how the person looks after them.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const timeZone = "UTC";
let schedules: Request[] = [
  {
    id: "news",
    spaceId: "default",
    title: "Morning news",
    instruction: "Tell me the news in five lines",
    timing: { repeat: "REPEAT_DAILY", time: "08:00", timeZone },
    state: "STATE_ACTIVE",
    nextAt: "2027-01-04T08:00:00Z",
  },
  {
    id: "trains",
    spaceId: "trip",
    title: "Look for trains",
    instruction: "Are there seats?",
    timing: { repeat: "REPEAT_WEEKLY", time: "09:30", weekdays: [1, 2, 3, 4, 5], timeZone: "Asia/Tokyo" },
    state: "STATE_PAUSED",
  },
  {
    id: "fares",
    spaceId: "trip",
    title: "Watch the fares",
    instruction: "Say when one falls",
    timing: { timeZone },
    state: "STATE_ACTIVE",
    nextAt: "2027-01-03T12:00:00Z",
  },
  {
    id: "call",
    spaceId: "trip",
    title: "Call the hotel",
    instruction: "Remind me to call",
    timing: { repeat: "REPEAT_ONCE", date: "2026-12-30", time: "10:00", timeZone },
    state: "STATE_ENDED",
    lastAt: "2026-12-30T10:00:00Z",
  },
];
/** The last request but for reading, for a test to look at. */
const asked = signal("");

const waiting: ((frame: JsonValue) => void)[] = [];
const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];

const SAID = {
  messageId: "due",
  contextId: "default",
  role: "ROLE_USER",
  parts: [{ text: "Tell me the news in five lines" }],
  metadata: { "dsh.participant": { kind: "KIND_HUMAN" }, "dsh.scheduled": { scheduleIds: ["news"] } },
};

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") return { spaces: [{ id: "default" }, { id: "trip", title: "Trip to Kyoto" }] };
  if (method === "ListSpaceTimeline") return { messages: request["spaceId"] === "default" ? [SAID] : [] };
  if (method === "ListSchedules") return { schedules };
  if (!/^(Create|Update|Run|Delete)Schedule$/.test(method)) return {};
  asked.set(JSON.stringify({ method, ...request }));
  const { scheduleId: id, paused, ...rest } = request;
  if (JSON.stringify(request).includes("REPEAT_ONCE"))
    throw new HostError("InvalidParamsError", "It isn't in the future");
  const isOn: Request = paused === undefined ? {} : { state: paused === true ? "STATE_PAUSED" : "STATE_ACTIVE" };
  if (method === "CreateSchedule") schedules = [...schedules, { id: "new", state: "STATE_ACTIVE", ...rest }];
  if (method === "UpdateSchedule") {
    schedules = schedules.map((one) => (one["id"] === id ? { ...one, ...rest, ...isOn } : one));
  }
  if (method === "DeleteSchedule") schedules = schedules.filter((one) => one["id"] !== id);
  for (const hear of waiting.splice(0)) hear({ schedules: { schedules } });
  return {};
}

const host: Connection = {
  here: true,
  // It refuses as a host does, not at once.
  call: (method, request) => Promise.resolve().then(() => answer(method, request)),
  sync: (): Changes => ({
    next: () =>
      new Promise((resolve) => {
        const frame = frames.shift();
        if (frame === undefined) waiting.push(resolve);
        else resolve(frame);
      }),
    close: () => {},
  }),
};

mount(() => (
  <Window id="main">
    <View class="flex-1">
      <Shell computer={computerWith(host)} />
      <Text testID="asked">{asked()}</Text>
    </View>
  </Window>
));
