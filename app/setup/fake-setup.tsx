// A computer whose dsh is set up, for the tests of `Setup`: it lacks what the storage has as `lacks`. "Install" stands for
// what the person does in a terminal, and `asked` in the storage is what the app has asked of the host.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, Storage, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "xshell-ui";

import type { Here, HostStatus } from "../connection/here";
import { Running } from "../home/Here";

const COMMAND = "npm install --global @deepseek-ai/dsh@1.2.3 pnpm@10";

const STATES: Record<string, HostStatus> = {
  node: { state: "noNode" },
  dsh: { state: "notInstalled", command: COMMAND },
  older: { state: "otherDsh", version: "1.0.0", command: COMMAND },
  newer: { state: "otherDsh", version: "9.0.0", command: null },
  pnpm: { state: "noPnpm", command: "npm install --global pnpm@10" },
  plugin: { state: "noPlugin" },
  otherPlugin: { state: "otherPlugin" },
  key: { state: "noModelKey" },
};
const AFTER: Record<string, string> = { node: "dsh", dsh: "plugin", older: "plugin", pnpm: "plugin" };

const lacks = signal((await Storage.getItem("lacks")) ?? "node");
/** How the next one that is asked of the host ends, when it fails. */
const fails = await Storage.getItem("fails");
let asked = 0;

const ask = async (what: string, then: string) => {
  asked += 1;
  await Storage.setItem("asked", what);
  if (fails !== null && asked === 1) throw Object.assign(new Error("as the test says"), { code: fails });
  lacks.set(then);
};

const host: Here = {
  status: () => STATES[lacks()] ?? { state: "ready" },
  createCode: () => Promise.reject(new Error("not in this test")),
  addPlugin: async () => ask("plugin", (await Storage.getItem("theirs")) === null ? "key" : "otherPlugin"),
  keepKey: (key) => ask(`key ${key}`, ""),
  connection: {
    here: true,
    call(method) {
      const answer: JsonValue = method === "ListSpaces" ? { spaces: [{ id: "default" }] } : { tasks: [] };
      return Promise.resolve(answer);
    },
    sync() {
      const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];
      return {
        next: () => {
          const frame = frames.shift();
          return frame === undefined ? new Promise(() => {}) : Promise.resolve(frame);
        },
        close: () => {},
      };
    },
  },
};

mount(() => (
  <Window id="main">
    <View>
      <Running host={host} />
      <Button label="Install" onPress={() => lacks.set(AFTER[lacks()] ?? "")} />
    </View>
  </Window>
));
