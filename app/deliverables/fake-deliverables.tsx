// A host in the app's own process on which files were handed over, for the tests of the deliverables: the app's pages, with
// what it has as the first. The last piece of a file that is "slow" is refused once, and a document has three pages.

// eslint-disable-next-line unicorn/prefer-node-protocol -- NSH declares its types without it
import { Buffer } from "buffer";

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, Scroll } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { Overview } from "../home/Overview";
import { Pages } from "../home/Pages";

/** A few bytes at a time, so that every file comes in pieces. */
const PIECE = 10;
const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface File {
  id: string;
  version: number;
  name: string;
  content: string | Buffer;
  spaceId?: string;
  minute: number;
}

const FILES: File[] = [
  { id: "sign", version: 1, name: "sign.md", content: "# Open\n\nFrom **ten**, every day", minute: 1 },
  { id: "sign", version: 2, name: "sign.md", content: "# Open\n\nFrom **nine**, except Sundays 周日休息", minute: 6 },
  { id: "plan", version: 1, name: "plan.docx", content: "", minute: 5 },
  { id: "page", version: 1, name: "trip.html", content: "<p>Kyoto</p>", spaceId: "trip", minute: 4 },
  { id: "photo", version: 1, name: "shop.PNG", content: Buffer.from(PICTURE, "base64"), minute: 3 },
  { id: "slow", version: 1, name: "slow.txt", content: "It takes two attempts to read", minute: 2 },
  { id: "parts", version: 1, name: "parts.zip", content: "PK", minute: 0 },
];

const urlOf = ({ id, version }: File) => `dsh-file:${id}/${version}`;

const artifact = (file: File): JsonValue => ({
  artifactId: file.id,
  name: file.name,
  description: `This is ${file.id} ${file.version}`,
  parts: [{ url: urlOf(file), filename: file.name }],
  metadata: {
    "dsh.deliverable": {
      spaceId: file.spaceId ?? "default",
      taskId: `task-${file.id}`,
      version: file.version,
      deliveredAt: `2026-12-23T02:0${file.minute}:00Z`,
    },
  },
});

const TASKS = [...new Set(FILES.map(({ id }) => id))].map((id): JsonValue => {
  const files = FILES.filter((file) => file.id === id);
  return {
    id: `task-${id}`,
    contextId: files[0]?.spaceId ?? "default",
    status: { state: "TASK_STATE_COMPLETED", timestamp: "2026-12-23T02:00:00Z" },
    artifacts: files.map(artifact),
    metadata: { "dsh.task": { title: `Make the ${id}` } },
  };
});

let refusing = true;

function read({ url, offset }: Request): JsonValue {
  const file = FILES.find((one) => urlOf(one) === url);
  if (file === undefined) throw new HostError("dshNoFileError", "nothing was handed over there");
  const content = Buffer.from(file.content as string);
  const from = Number(offset);
  if (file.id === "slow" && from + PIECE >= content.length && refusing) {
    refusing = false;
    throw new HostError("dshOfflineError", "the connection to dsh was lost");
  }
  return { data: content.subarray(from, from + PIECE).toString("base64"), size: String(content.length) };
}

function answer(method: Method, request: Request): JsonValue {
  switch (method) {
    case "ListSpaces":
      return { spaces: [{ id: "default" }, { id: "trip", title: "Trip to Kyoto" }] };
    case "ListTasks":
      return { tasks: TASKS };
    case "ListSpaceTimeline":
      return {
        messages: [
          {
            messageId: "m1",
            contextId: "default",
            role: "ROLE_AGENT",
            parts: [{ url: "dsh-file:sign/1", filename: "sign.md" }],
            metadata: { "dsh.participant": { kind: "KIND_SUPERAGENT" } },
          },
        ],
      };
    case "OpenFile":
      return read(request);
    case "RenderPreview":
      return { image: PICTURE, pageCount: 3 };
    case "SendMessage":
      throw new HostError("InternalError", "nobody listens");
  }
}

const host: Connection = {
  // What it throws, the promise rejects with.
  call: (method, request) => new Promise((resolve) => resolve(answer(method, request))),
  sync(): Changes {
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
};

mount(() => (
  <Window id="main">
    <Pages
      home={() => (
        <Scroll class="flex-1">
          <Overview host={host} />
        </Scroll>
      )}
    />
  </Window>
));
