// A desktop app that is the host, for the tests of `Desktop`: the test puts the states of its host's tasks
// in the storage as `tasks`, and finds `left` there once the app has let go of the host.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, Storage, Text } from "nsh";
import { Button } from "xshell-ui";

import type { ThisComputer } from "../computers/this-computer";
import type { HostStatus } from "../connection/here";
import { Desktop } from "./Desktop";

const tasks = (await Storage.getItem("tasks"))?.split(" ") ?? [];
const answering = (await Storage.getItem("answering")) !== null;
const status = signal<HostStatus>({ state: "ready" });

const ANSWERS: Record<string, JsonValue> = {
  ListSpaces: { spaces: [{ id: "default" }] },
  ListTasks: { tasks: tasks.map((state, id) => ({ id: String(id), contextId: "default", status: { state } })) },
};

const computer = signal<ThisComputer>({
  state: "host",
  host: {
    status: () => status(),
    createCode: () => Promise.reject(new Error("not in this test")),
    addPlugin: () => Promise.reject(new Error("not in this test")),
    keepKey: () => Promise.reject(new Error("not in this test")),
    connection: {
      here: true,
      call: (method) => Promise.resolve(ANSWERS[method] ?? {}),
      sync() {
        const frames: JsonValue[] = [{ versions: { dsh: "v1", a2a: "1.0" } }];
        if (answering) frames.push({ activity: { spaceId: "default", working: {} } });
        return {
          next: () => {
            const frame = frames.shift();
            return frame === undefined ? new Promise(() => {}) : Promise.resolve(frame);
          },
          close: () => {},
        };
      },
    },
  },
});

mount(() => (
  <Desktop computer={computer()} leave={() => Storage.setItem("left", "yes")}>
    <Text>The app</Text>
    <Button label="Lose dsh" onPress={() => status.set({ state: "offline", reason: "gone" })} />
    <Button label="Stop using it" onPress={() => computer.set({ state: "unused" })} />
  </Desktop>
));
