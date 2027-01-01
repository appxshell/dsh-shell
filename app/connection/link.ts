// The server reached over link, one stream for each call. `docs/reference/protocol.md` says what goes over it.

import { LINK_PROTOCOL } from "@appxshell/dsh-protocol";
import { Link } from "xshell-link";

import { type Changes, type Connection, outcome } from "./index";
import { lines } from "./lines";

const encode = (method: string, request: unknown) => new TextEncoder().encode(JSON.stringify({ method, request }));

/** The server that this device has joined as `host`. */
export function linked(host: string): Connection {
  return {
    async call(method, request) {
      const answer = await Link.request(host, LINK_PROTOCOL, encode(method, request));
      return outcome(new TextDecoder().decode(answer));
    },
    sync: () => sync(host),
  };
}

function sync(host: string): Changes {
  const opening = Link.open(host, LINK_PROTOCOL).then(async (stream) => {
    await stream.send(encode("Sync", {}));
    await stream.finish();
    return { stream, next: lines(() => stream.read()) };
  });
  return {
    async next() {
      const line = await (await opening).next();
      if (line === null) throw new Error("The server ended the stream");
      return outcome(line);
    },
    close: () => void opening.then(({ stream }) => stream.close()).catch(() => {}),
  };
}
