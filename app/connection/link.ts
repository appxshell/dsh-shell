// The server reached over link, in HTTP. `docs/reference/protocol.md` has the paths.

import type { JsonValue } from "@bufbuild/protobuf";
import { Link } from "xshell-link-nsh";

import { type Changes, type Connection, type Method, ServerError } from "./index";
import { lines } from "./lines";

const PATHS: Record<Method, string> = { ListSpaces: "/spaces", ListTasks: "/tasks" };

/** The server on the computer that this device has joined as `host`. */
export function linked(host: string): Connection {
  return {
    async call(method, request) {
      const query = new URLSearchParams(Object.entries(request).map(([name, value]) => [name, String(value)]));
      const answer = await get(host, `${PATHS[method]}?${query}`);
      return (await answer.json()) as JsonValue;
    },
    sync: () => sync(host),
  };
}

function sync(host: string): Changes {
  const stopping = new AbortController();
  const opening = get(host, "/sync", stopping.signal).then(({ body }) => {
    const reader = body?.getReader();
    return lines(async () => (await reader?.read())?.value ?? null);
  });
  return {
    async next() {
      const line = await (await opening)();
      return line === null ? undefined : (JSON.parse(line) as JsonValue);
    },
    close: () => stopping.abort(),
  };
}

async function get(host: string, path: string, signal?: AbortSignal): Promise<Response> {
  const answer = await Link.fetch(host, path, { signal });
  if (answer.ok) return answer;
  const refusal = (await answer.json().catch(() => null)) as { error?: { name: string; message: string } } | null;
  // link itself refuses without a word while the server is still starting.
  const { name, message } = refusal?.error ?? { name: "InternalError", message: `The server said ${answer.status}` };
  throw new ServerError(name, message);
}
