// A host in the app's own process with one Space, for the tests of what is in it. Every server answers but the one whose
// name is "Broken". A phone isn't the computer that the host is on.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, platform, Scroll, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { Overview } from "../home/Overview";
import { Pages } from "../home/Pages";

interface Kept {
  mcpServers: Request[];
  skills: Request[];
}

let contents: Kept = { mcpServers: [], skills: [] };
/** The last request but for reading, for a test to look at. */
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
  if (method === "ListSpaces") return { spaces: [{ id: "default" }, { id: "trip", title: "Trip to Kyoto" }] };
  if (method.startsWith("List")) return {};
  if (method === "GetSpaceContents") return now();
  asked.set(JSON.stringify(request));
  change(method, request);
  for (const hear of waiting.splice(0)) hear({ contents: now() });
  return now();
}

const now = (): JsonValue => ({ spaceId: "trip", ...contents });

function change(method: Method, request: Request) {
  const { mcpServers, skills } = contents;
  if (method === "AddMcpServer") {
    const { title = "", commandLine, url, onlyReads = false } = request;
    if (title === "Broken") throw new HostError("dshServerFailedError", "connect: Error: spawn npx ENOENT");
    const at: Request = url === undefined ? { commandLine: commandLine ?? "" } : { url };
    contents = {
      skills,
      mcpServers: [...mcpServers, { id: "maps", title, ...at, tools: ["search", "route"], onlyReads }],
    };
  }
  if (method === "RemoveMcpServer") {
    contents = { skills, mcpServers: mcpServers.filter(({ id }) => id !== request["serverId"]) };
  }
  if (method === "SaveSkill") {
    contents = { mcpServers, skills: [{ ...(request["skill"] as Request), id: "packing" }] };
  }
  if (method === "RemoveSkill") contents = { mcpServers, skills: [] };
}

mount(() => (
  <Window id="main">
    <View class="flex-1">
      <Pages
        home={() => (
          <Scroll class="flex-1">
            <Overview host={host} />
          </Scroll>
        )}
      />
      <Text testID="asked">{asked()}</Text>
    </View>
  </Window>
));
