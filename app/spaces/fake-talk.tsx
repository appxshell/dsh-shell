// A host in the app's own process whose SuperAgent answers, for the tests of the conversation: the app's pages, with a list
// of its spaces as the first. What it does depends on what is said to it.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const VERSIONS = { versions: { dsh: "v1", a2a: "1.0" } };

const message = (messageId: string, role: "ROLE_USER" | "ROLE_AGENT", text: string) => ({
  messageId,
  contextId: "default",
  role,
  parts: [{ text }],
  metadata: { "dsh.participant": { kind: role === "ROLE_USER" ? "KIND_HUMAN" : "KIND_SUPERAGENT" } },
});

const asked = (text: string) => message("asked", "ROLE_USER", text);
/** The latest of what was said, and what was said before it. */
const LATEST = [
  ...Array.from({ length: 40 }, (_, at) => message(`n${at}`, "ROLE_USER", `Note ${at}`)),
  message("m3", "ROLE_USER", "Is it far?"),
  message("m4", "ROLE_AGENT", "About **two hours**."),
];
const EARLIER = [message("m1", "ROLE_USER", "Hi there"), message("m2", "ROLE_AGENT", "Good morning")];

/** What the trip's lead and the SuperAgent wrote to each other, as the trip shows it. */
const between = (
  messageId: string,
  who: Record<string, string>,
  [from, to]: [string, string],
  text: string,
): JsonValue => ({
  messageId,
  contextId: "trip",
  role: "ROLE_AGENT",
  parts: [{ text }],
  metadata: { "dsh.participant": who, "dsh.between": { fromSpaceId: from, toSpaceId: to } },
});
const IN_TRIP = [
  between("b1", { kind: "KIND_SUPERAGENT" }, ["default", "trip"], "When do they leave?"),
  between("b2", { kind: "KIND_BOT", botId: "general", displayName: "General Bot" }, ["trip", "default"], "On Friday."),
];

const waiting: ((frame: JsonValue | undefined) => void)[] = [];
const frames: (JsonValue | undefined)[] = [];
const tell = (frame: JsonValue | undefined) => {
  const next = waiting.shift();
  if (next) next(frame);
  else frames.push(frame);
};

const activity = (now: Record<string, JsonValue>): JsonValue => ({ activity: { spaceId: "default", ...now } });

/** What is told after each thing that is said, one a moment after the other. */
const SCRIPTS: Record<string, (JsonValue | undefined)[]> = {
  "Plan a trip": [
    asked("Plan a trip"),
    activity({ working: {} }),
    activity({ saying: "Where " }),
    activity({ saying: "to?" }),
    message("m6", "ROLE_AGENT", "Where to, and when?"),
    activity({ idle: {} }),
  ].map((frame) => (isMessage(frame) ? { a2a: { message: frame } } : frame)),
  "Break off": [activity({ working: {} }), activity({ saying: "Well" }), activity({ idle: { failure: "no credit" } })],
  "Go away": [undefined],
};

function isMessage(frame: JsonValue): boolean {
  return typeof frame === "object" && frame !== null && "messageId" in frame;
}

let streams = 0;
let losing = true;

const host: Connection = {
  here: true,
  // What it throws, the promise rejects with.
  call: (method, request) => new Promise((resolve) => resolve(answer(method, request))),
  sync(): Changes {
    streams += 1;
    // dsh is away from then on.
    if (streams > 1) {
      const gone = new HostError("dshOfflineError", "the connection to dsh was lost");
      return { next: () => Promise.reject(gone), close: () => {} };
    }
    frames.push(VERSIONS);
    return {
      next: () =>
        new Promise((resolve) => {
          if (frames.length > 0) resolve(frames.shift());
          else waiting.push(resolve);
        }),
      close: () => {},
    };
  },
};

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") {
    return {
      spaces: [
        { id: "default" },
        { id: "trip", title: "Trip to Kyoto", leadBotId: "general" },
        { id: "new", title: "Nothing yet" },
      ],
    };
  }
  if (method === "ListTasks") return { tasks: [] };
  if (method === "ListSpaceTimeline") return timeline(request);
  if (method === "SendMessage") return hear(request);
  throw new HostError("dshNoFileError", "nothing was handed over");
}

function timeline({ spaceId, pageToken }: Request): JsonValue {
  if (spaceId !== "default") return { messages: spaceId === "trip" ? IN_TRIP : [] };
  return pageToken === "" ? { messages: LATEST, nextPageToken: "earlier" } : { messages: EARLIER };
}

interface Said {
  messageId: string;
  contextId: string;
  parts: { text: string }[];
  metadata: { "dsh.mentions": { botIds?: string[] } };
}

function hear({ message: said }: Request): JsonValue {
  const { messageId, contextId, parts, metadata } = said as unknown as Said;
  const text = parts[0]?.text ?? "";
  const { botIds = [] } = metadata["dsh.mentions"];
  if (contextId === "trip") {
    // Who hears it, answers.
    const who = { kind: "KIND_BOT", botId: botIds[0] ?? "general", displayName: botIds.join(" and ") || "General Bot" };
    setTimeout(
      () =>
        tell({
          a2a: {
            message: {
              ...message(`${messageId}!`, "ROLE_AGENT", "I am on it"),
              contextId,
              metadata: { "dsh.participant": who },
            },
          },
        }),
      100,
    );
    return {};
  }
  if (text === "Lose this" && losing) {
    losing = false;
    throw new HostError("InternalError", "it was lost");
  }
  const script = SCRIPTS[text] ?? [message(messageId, "ROLE_USER", text)].map((frame) => ({ a2a: { message: frame } }));
  for (const [index, frame] of script.entries()) {
    setTimeout(() => tell(withId(frame, messageId)), 400 * (index + 1));
  }
  return {};
}

/** The person's own message comes back with the id that the app gave it. */
function withId(frame: JsonValue | undefined, messageId: string): JsonValue | undefined {
  if (frame === undefined) return undefined;
  return JSON.parse(JSON.stringify(frame).replace('"asked"', JSON.stringify(messageId))) as JsonValue;
}

mount(() => (
  <Window id="main">
    <Shell computer={computerWith(host)} />
  </Window>
));
