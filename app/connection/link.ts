// The host reached over link, in HTTP. `docs/reference/protocol.md` has the paths.

import type { JsonValue } from "@bufbuild/protobuf";
import { Link } from "xshell-link-nsh";

import { type Changes, type Connection, HostError, type Method, type Request } from "./index";
import { lines } from "./lines";

/** The host on the computer that this device has joined as `host`. */
export function linked(host: string): Connection {
  return {
    here: false,
    async call(method, request) {
      const answer = await ask(host, ...inHttp(method, request));
      return (await answer.json()) as JsonValue;
    },
    sync: () => sync(host),
  };
}

/** The address that the host has for a method, with the request in it or as its body. */
function inHttp(method: Method, request: Request): [path: string, init?: RequestInit] {
  switch (method) {
    case "AddMcpServer":
      return [`${inSpace(request)}/mcpServers`, { method: "POST", body: JSON.stringify(request) }];
    case "AddMember":
      return [`${inSpace(request)}/members`, { method: "POST", body: JSON.stringify(request) }];
    case "CancelTask":
      return [`/tasks/${segment(request["id"])}:cancel`, { method: "POST", body: JSON.stringify(request) }];
    case "CreateSchedule":
      return ["/schedules", { method: "POST", body: JSON.stringify(request) }];
    case "CreateSpace":
      return ["/spaces", { method: "POST", body: JSON.stringify(request) }];
    case "DeleteMemory":
      return ["/memory:delete", { method: "POST", body: JSON.stringify(request) }];
    case "DeleteSchedule":
      return [schedule(request), { method: "DELETE" }];
    case "EditMemory":
      return ["/memory", { method: "POST", body: JSON.stringify(request) }];
    case "GetSpaceContents":
      return [`${inSpace(request)}/contents`];
    case "GetTask":
      return [`/tasks/${segment(request["id"])}`];
    case "ListSpaceActivity": {
      const { spaceId: _, ...page } = request;
      return [`${inSpace(request)}/activity?${query(page)}`];
    }
    case "ListMemory":
      return [`/memory?${query(request)}`];
    case "ListSchedules":
      return ["/schedules"];
    case "ListSpaces":
      return [`/spaces?${query(request)}`];
    case "ListSpaceTimeline": {
      const { spaceId: _, ...page } = request;
      return [`${inSpace(request)}/timeline?${query(page)}`];
    }
    case "ListTasks":
      return [`/tasks?${query(request)}`];
    case "OpenFile":
      return [`/files?${query(request)}`];
    case "RemoveMcpServer":
      return [`${inSpace(request)}/mcpServers/${segment(request["serverId"])}`, { method: "DELETE" }];
    case "RemoveMember":
      return [`${inSpace(request)}/members/${segment(request["botId"])}`, { method: "DELETE" }];
    case "RemoveSkill":
      return [`${inSpace(request)}/skills/${segment(request["skillId"])}`, { method: "DELETE" }];
    case "RenderPreview":
      return [`/previews?${query(request)}`];
    case "RunSchedule":
      return [`${schedule(request)}/runs`, { method: "POST" }];
    case "SaveSkill":
      return [`${inSpace(request)}/skills`, { method: "POST", body: JSON.stringify(request) }];
    case "SendMessage":
      return ["/message:send", { method: "POST", body: JSON.stringify(request) }];
    case "UpdateSchedule":
      return [schedule(request), { method: "PATCH", body: JSON.stringify(request) }];
    case "UpdateSpace":
      return [inSpace(request), { method: "PATCH", body: JSON.stringify(request) }];
  }
}

const schedule = ({ scheduleId }: Request) => `/schedules/${segment(scheduleId)}`;

const inSpace = ({ spaceId }: Request) => `/spaces/${segment(spaceId)}`;

const segment = (value: JsonValue | undefined) => encodeURIComponent(inQuery(value));

function query(fields: Request): string {
  return new URLSearchParams(Object.entries(fields).map(([name, value]) => [name, inQuery(value)])).toString();
}

const inQuery = (value: JsonValue | undefined) => (typeof value === "string" ? value : JSON.stringify(value ?? ""));

function sync(host: string): Changes {
  const stopping = new AbortController();
  const opening = ask(host, "/sync", { signal: stopping.signal }).then(({ body }) => {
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

async function ask(host: string, path: string, init?: RequestInit): Promise<Response> {
  const answer = await Link.fetch(host, path, init);
  if (answer.ok) return answer;
  const refusal = (await answer.json().catch(() => null)) as { error?: { name: string; message: string } } | null;
  // link itself refuses without a word while the host is still starting.
  const { name, message } = refusal?.error ?? { name: "InternalError", message: `The host said ${answer.status}` };
  throw new HostError(name, message);
}
