// A host in the app's own process with one Space that works in folders, for the tests of making another. It refuses a
// Space called "Broken", as if its folder were gone. A phone isn't the computer that the host is on.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, platform, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const spaces: Request[] = [
  { id: "default" },
  {
    id: "trip",
    title: "Trip to Kyoto",
    leadBotId: "general",
    memberBotIds: ["researcher"],
    folders: [
      { id: "1", title: "Travel" },
      { id: "2", title: "Photos" },
    ],
  },
];
/** The last request for a new Space, for a test to look at. */
const asked = signal("");

const waiting: ((frame: JsonValue) => void)[] = [];
const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];

const host: Connection = {
  here: platform.os !== "ios",
  // Like a host, it takes a moment.
  async call(method, request) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return answer(method, request);
  },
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

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") return { spaces };
  if (method === "ListBots") return { bots: ["general", "researcher", "writer"].map((id) => ({ id, builtIn: true })) };
  if (method !== "CreateSpace") return {};
  asked.set(JSON.stringify(request));
  if (request["title"] === "Broken") throw new HostError("dshNoFolderError", "There is no folder");
  const space = { id: "shop", title: request["title"] ?? "", leadBotId: "general" };
  for (const hear of waiting.splice(0)) hear({ space });
  return space;
}

mount(() => (
  <Window id="main">
    <View class="flex-1">
      <Shell computer={computerWith(host)} />
      <Text testID="asked">{asked()}</Text>
    </View>
  </Window>
));
