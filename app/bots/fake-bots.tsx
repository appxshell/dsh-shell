// A host in the app's own process with a Bot that the person has made and a draft of another, for the tests of how they look
// after them.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import type { Changes, Connection, Method, Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const bot = ({ botId, name, covers, examples = [], instructions = "" }: Request, more: Request = {}): Request => ({
  id: botId ?? "",
  card: { name: name ?? "", description: covers ?? "", skills: [{ examples }] },
  instructions,
  ...more,
});

const COOK = { botId: "bot0c00c00c", name: "Cook", covers: "What to eat", examples: ["A dinner for two"] };
const DRAFT = { ...COOK, botId: "bot0b00b00b", name: "Bookkeeper", covers: "Your bills", examples: ["Sort my bills"] };

let bots = [
  bot({ botId: "general", name: "General Bot", covers: "told in English" }, { builtIn: true }),
  bot({ botId: "writer", name: "Writer", covers: "told in English" }, { builtIn: true }),
  bot({ ...COOK, instructions: "Nothing with meat" }),
];
const SPACES: JsonValue[] = [
  { id: "default" },
  { id: "feast", title: "The feast", leadBotId: "general", memberBotIds: [COOK.botId] },
];
const DRAFTED = {
  messageId: "default/7",
  contextId: "default",
  role: "ROLE_AGENT",
  parts: [{ text: DRAFT.name }],
  metadata: { "dsh.participant": { kind: "KIND_SUPERAGENT" }, "dsh.bot_draft": DRAFT },
};

/** The last request but for reading, for a test to look at. */
const asked = signal("");
const waiting: ((frame: JsonValue) => void)[] = [];
const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") return { spaces: SPACES };
  if (method === "ListBots") return { bots };
  if (method === "ListSpaceTimeline") return { messages: request["spaceId"] === "default" ? [DRAFTED] : [] };
  if (method !== "SaveBot" && method !== "ArchiveBot") return {};
  asked.set(JSON.stringify(request));
  const { botId, archived = false } = request;
  const others = bots.filter(({ id }) => id !== botId);
  const before = bots.find(({ id }) => id === botId);
  bots = [...others, method === "SaveBot" ? bot(request) : { ...before, archived }];
  for (const hear of waiting.splice(0)) hear({ bots: { bots } });
  return {};
}

const host: Connection = {
  here: true,
  call: (method, request) => Promise.resolve(answer(method, request)),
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
