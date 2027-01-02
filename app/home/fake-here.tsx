// A host in the app's own process that follows a script, for the tests of `Running`: dsh has no model at first, and has one
// once the person presses "Give it a key"; "Stop dsh" takes dsh away. A code is used by the first press on "Pair".

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "xshell-ui";

import type { Here, HostStatus, PairingCode } from "../connection/here";
import { Running } from "./Here";

const status = signal<HostStatus>({ state: "noModelKey" });
let used: (device: string | null) => void = () => {};

const code: PairingCode = {
  text: "link1code",
  localOnly: true,
  paired: () =>
    new Promise((resolve) => {
      used = resolve;
    }),
  cancel: () => used(null),
};

const host: Here = {
  status: () => status(),
  createCode: () => Promise.resolve(code),
  addPlugin: () => Promise.resolve(),
  keepKey: () => Promise.resolve(),
  connection: {
    here: true,
    call(method) {
      const answer: JsonValue = method === "ListSpaces" ? { spaces: [{ id: "default" }] } : { tasks: [] };
      return Promise.resolve(answer);
    },
    sync() {
      let begun = false;
      return {
        next() {
          if (begun) return new Promise<undefined>(() => {});
          begun = true;
          return Promise.resolve({ versions: { dsh: "v1", a2a: "1.0" } });
        },
        close: () => {},
      };
    },
  },
};

mount(() => (
  <Window id="main">
    <View>
      <View class="flex-row">
        <Button label="Give it a key" onPress={() => status.set({ state: "ready" })} />
        <Button label="Stop dsh" onPress={() => status.set({ state: "offline", reason: "gone" })} />
        <Button label="Pair" onPress={() => used("My iPhone")} />
      </View>
      <Running host={host} />
    </View>
  </Window>
));
