// A host in the app's own process with a Space that works in folders, one more with another folder, and one that is put
// away, for the tests of making another and changing them. It refuses a Space called "Broken", as if its folder were gone. A
// phone isn't the computer that the host is on.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, platform, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

let spaces: Request[] = [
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
  { id: "paint", title: "Paint the hall", leadBotId: "writer", folders: [{ id: "3", title: "Colors" }] },
  { id: "move", title: "The move", leadBotId: "general", archived: true },
];
/** The last request for a new Space or a change, for a test to look at. */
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
  if (!["CreateSpace", "UpdateSpace", "AddMember", "RemoveMember"].includes(method)) return {};
  asked.set(JSON.stringify(request));
  if (request["title"] === "Broken") throw new HostError("dshNoFolderError", "There is no folder");
  const was = spaces.find(({ id }) => id === request["spaceId"]) ?? { id: "shop", leadBotId: "general" };
  const space = { ...was, ...changeOf(method, request, was) };
  spaces = [...spaces.filter(({ id }) => id !== space["id"]), space];
  for (const hear of waiting.splice(0)) hear({ space });
  return space;
}

function changeOf(method: Method, request: Request, was: Request): Request {
  const { title, archived, folders, botId = "" } = request;
  const members = (was["memberBotIds"] ?? []) as JsonValue[];
  if (method === "AddMember") return { memberBotIds: [...members, botId] };
  if (method === "RemoveMember") return { memberBotIds: members.filter((id) => id !== botId) };
  if (method === "UpdateSpace" && folders !== undefined) {
    const ids = ((folders as Request)["folders"] ?? []) as { id: string }[];
    const known = spaces.flatMap((space) => (space["folders"] ?? []) as { id: string; title: string }[]);
    return { folders: ids.flatMap(({ id }) => known.find((folder) => folder.id === id) ?? []) };
  }
  return { ...(title !== undefined && { title }), ...(archived !== undefined && { archived }) };
}

mount(() => (
  <Window id="main">
    <View class="flex-1">
      <Shell computer={computerWith(host)} />
      <Text testID="asked">{asked()}</Text>
    </View>
  </Window>
));
