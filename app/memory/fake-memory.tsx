// A host in the app's own process whose agents remember something, for the tests of how the person looks after it.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import type { Changes, Connection, Method, Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

/** What each has, by its card. */
let kept: Record<string, string[]> = {
  superagent: ["Likes trains more than planes", "Call them Aning"],
  "bot/writer": ["Short letters go down well"],
  "space/trip": ["Leaving on April 4", "Kyoto first, then Nara"],
};
/** The last request but for reading, for a test to look at. */
const asked = signal("");

const waiting: ((frame: JsonValue) => void)[] = [];
const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];

const memory = (card: string): JsonValue => ({
  card,
  entries: (kept[card] ?? []).map((text) => ({ id: `id of ${text}`, text })),
});

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") return { spaces: [{ id: "default" }, { id: "trip", title: "Trip to Kyoto" }] };
  if (method === "ListMemory") return { memories: Object.keys(kept).map(memory) };
  if (method !== "EditMemory" && method !== "DeleteMemory") return {};
  asked.set(JSON.stringify(request));
  const card = request["card"] as string;
  const before = kept[card] ?? [];
  kept = { ...kept, [card]: method === "EditMemory" ? edited(before, request) : without(before, request) };
  for (const hear of waiting.splice(0)) hear({ memory: memory(card) });
  return memory(card);
}

function edited(before: string[], { entryId, text }: Request): string[] {
  const now = text as string;
  return entryId === undefined ? [...before, now] : before.map((one) => (entryId === `id of ${one}` ? now : one));
}

function without(before: string[], { entryIds }: Request): string[] {
  const gone = entryIds as string[];
  return before.filter((one) => !gone.includes(`id of ${one}`));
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
