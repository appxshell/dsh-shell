// What was said in a space: read a page at a time, and followed from then on.

import {
  type Message,
  MessageSchema,
  Role,
  SendMessageRequestSchema,
  type TaskState,
} from "@appxshell/dsh-protocol/a2a";
import {
  type BetweenSpaces,
  BetweenSpacesSchema,
  type BotDraft,
  BotDraftSchema,
  HandoffSchema,
  ListSpaceTimelineResponseSchema,
  type Participant,
  Participant_Kind,
  ParticipantSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type JsonValue, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { timestampMs, TimestampSchema } from "@bufbuild/protobuf/wkt";
import { effect, signal } from "nsh";

import { type Followed, LENIENT } from "../connection/follow";
import type { Connection, Request } from "../connection/index";
import { type Settled, settledIn } from "../tasks/decisions";
import { SUPERAGENT } from "./bots";

export interface HandedOver {
  /** What the host knows it by. */
  url: string;
  name: string;
}

/** Work that goes from a lead to a Bot, or back. What it is then, or came to, is the text of its line. */
export interface HandedOn {
  /** Who gets it. */
  to: string;
  /** What the work is. Empty when more is said about it, and when it comes back. */
  title: string;
  /** How it ended, when it comes back. */
  outcome: TaskState;
}

export interface Line {
  id: string;
  /** In milliseconds. Unknown until the host has it. */
  at?: number;
  /** The id of the task that it stands for, which then is all there is to it. */
  task?: string;
  handoff?: HandedOn;
  mine: boolean;
  /** Who said it, when that is a Bot or the SuperAgent. */
  from: string;
  /** The Spaces that it was written from and to, when it is from one to another. */
  between?: BetweenSpaces;
  /** Whether the lead was told it because it was time for it, and not by the person just then. */
  scheduled?: boolean;
  /** A Bot that it has drafted, which then is all there is to it. */
  draft?: BotDraft;
  text: string;
  /** What was handed over, which then is all there is to it. */
  files: HandedOver[];
  /** What was asked and answered, which then is all there is to it. */
  settled: Settled[];
  /** `sent` until the lead has taken it up, which waits while it is at something else. */
  state: "said" | "sent" | "failed";
}

/** The accessors are tracked where they are read. */
export interface Conversation {
  /** The earliest first. `undefined` until they have been read. */
  lines: () => Line[] | undefined;
  /** Why it can't be read, when it can't. */
  trouble: () => unknown;
  /** Reads what was said before the first line, if there is more. */
  readEarlier: () => Promise<void>;
  say: (text: string) => Promise<void>;
  /** Sends what couldn't be sent once more. It is said once, even when the host had it already. */
  sayAgain: (line: Line) => Promise<void>;
}

/** Belongs to the component that calls it, and ends with it. */
export function converse({ host, opened, onMessage }: Followed, spaceId: string): Conversation & { stop: () => void } {
  const lines = signal<Line[] | undefined>(undefined);
  const trouble = signal<unknown>(undefined);
  /** Where the page before the first line begins. Empty when there is none. */
  let earlier = "";
  let readingEarlier = false;
  /** What was heard since the stream was opened, which a page that is being read may lack. */
  let heard = new Set<string>();

  const put = (line: Line) => lines.set([...(lines() ?? []).filter(({ id }) => id !== line.id), line]);

  const read = async (pageToken: string) => {
    const answer = await host.call("ListSpaceTimeline", { spaceId, pageToken });
    const { messages, nextPageToken } = fromJson(ListSpaceTimelineResponseSchema, answer, LENIENT);
    return { said: messages.map(lineOf), before: nextPageToken };
  };

  const readLatest = async (stream: number) => {
    heard = new Set();
    try {
      const { said, before } = await read("");
      // Another stream has been opened meanwhile, and what was said is read for that one.
      if (opened() !== stream) return;
      const known = lines() ?? [];
      const overlap = known.findIndex(({ id }) => id === said[0]?.id);
      const ids = new Set(said.map(({ id }) => id));
      const older = overlap > 0 ? known.slice(0, overlap).filter(({ state }) => state === "said") : [];
      const newer = known.filter(({ id, state }) => !ids.has(id) && (state !== "said" || heard.has(id)));
      lines.set([...older, ...said, ...newer]);
      if (overlap <= 0) earlier = before;
      trouble.set(undefined);
    } catch (error) {
      if (opened() === stream) trouble.set(error);
    }
  };
  effect(() => {
    const stream = opened();
    if (stream > 0) void readLatest(stream);
  });

  const stop = onMessage((message) => {
    if (message.contextId !== spaceId) return;
    heard.add(message.messageId);
    const known = lines()?.find(({ id }) => id === message.messageId);
    if (known?.state !== "said") put(lineOf(message));
  });

  const sendAndShow = async (line: Line) => {
    put({ ...line, state: "sent" });
    try {
      await send(host, line, { contextId: spaceId });
    } catch {
      const now = lines()?.find(({ id }) => id === line.id);
      if (now?.state === "sent") put({ ...now, state: "failed" });
    }
  };

  return {
    lines,
    trouble,
    async readEarlier() {
      if (earlier === "" || readingEarlier) return;
      readingEarlier = true;
      const from = earlier;
      try {
        const { said, before } = await read(from);
        if (earlier === from) {
          lines.set([...said, ...(lines() ?? [])]);
          earlier = before;
        }
      } catch {
        // It is asked for again when the person scrolls there again.
      }
      readingEarlier = false;
    },
    say: (text) => sendAndShow(newLine(text)),
    sayAgain: sendAndShow,
    stop,
  };
}

/** What the person is about to say. */
export const newLine = (text: string): Line => ({
  id: crypto.randomUUID(),
  mine: true,
  from: "",
  text,
  files: [],
  settled: [],
  state: "sent",
});

/** Says it, in a space or to whoever does a task. Said once, however often it is sent. */
export async function send(
  host: Connection,
  line: Line,
  where: Pick<MessageInitShape<typeof MessageSchema>, "contextId" | "taskId" | "referenceTaskIds">,
): Promise<void> {
  const message = create(MessageSchema, {
    ...where,
    messageId: line.id,
    role: Role.USER,
    parts: [{ content: { case: "text", value: line.text } }],
  });
  const request = create(SendMessageRequestSchema, { message });
  await host.call("SendMessage", toJson(SendMessageRequestSchema, request) as Request);
}

export function lineOf({ messageId: id, taskId, role, parts, metadata }: Message): Line {
  const text = parts.flatMap(({ content }) => (content.case === "text" ? [content.value] : [])).join("\n\n");
  const participant = fromJson(ParticipantSchema, metadata?.["dsh.participant"] ?? {}, LENIENT);
  const between = metadata?.["dsh.between"];
  const handoff = metadata?.["dsh.handoff"];
  const draft = metadata?.["dsh.bot_draft"];
  const time = metadata?.["dsh.time"];
  const files = parts.flatMap(({ content, filename: name }) =>
    content.case === "url" ? [{ url: content.value, name }] : [],
  );
  return {
    id,
    ...(time !== undefined && { at: timestampMs(fromJson(TimestampSchema, time)) }),
    ...(parts.length === 0 && taskId !== "" && { task: taskId }),
    ...(handoff !== undefined && { handoff: handedOnIn(handoff) }),
    // A lead speaks to a Bot as the person speaks to the lead.
    mine: role === Role.USER && handoff === undefined,
    from: nameOf(participant),
    scheduled: metadata?.["dsh.scheduled"] !== undefined,
    ...(between !== undefined && { between: fromJson(BetweenSpacesSchema, between, LENIENT) }),
    ...(draft !== undefined && { draft: fromJson(BotDraftSchema, draft, LENIENT) }),
    text,
    files,
    settled: settledIn(parts),
    state: "said",
  };
}

function handedOnIn(handoff: JsonValue): HandedOn {
  const { to, title, outcome } = fromJson(HandoffSchema, handoff, LENIENT);
  return { to: to === undefined ? "" : nameOf(to), title, outcome };
}

function nameOf({ kind, displayName }: Participant): string {
  return kind === Participant_Kind.SUPERAGENT ? SUPERAGENT : displayName;
}
