// What was said in a space: read a page at a time, and followed from then on.

import { type Message, MessageSchema, Role, SendMessageRequestSchema } from "@appxshell/dsh-protocol/a2a";
import {
  type BetweenSpaces,
  BetweenSpacesSchema,
  ListSpaceTimelineResponseSchema,
  MentionsSchema,
  type Participant,
  Participant_Kind,
  ParticipantSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { effect, signal } from "nsh";

import { type Followed, LENIENT } from "../connection/follow";
import type { Request } from "../connection/index";
import { type Settled, settledIn } from "../tasks/decisions";

export interface HandedOver {
  /** What the host knows it by. */
  url: string;
  name: string;
}

export interface Line {
  id: string;
  mine: boolean;
  /** The Bots that the person said it to, when that wasn't the lead. Only for what is being sent. */
  to?: string[];
  /** Who said it, when that is a Bot or the SuperAgent. */
  from: string;
  /** The Spaces that it was written from and to, when it is from one to another. */
  between?: BetweenSpaces;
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
  /** `bots` are those that it is for, when it isn't for the lead. */
  say: (text: string, bots: string[]) => Promise<void>;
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

  const send = async (line: Line) => {
    put({ ...line, state: "sent" });
    const message = create(MessageSchema, {
      messageId: line.id,
      contextId: spaceId,
      role: Role.USER,
      parts: [{ content: { case: "text", value: line.text } }],
      metadata: { "dsh.mentions": toJson(MentionsSchema, create(MentionsSchema, { botIds: line.to })) },
    });
    const request = toJson(SendMessageRequestSchema, create(SendMessageRequestSchema, { message })) as Request;
    try {
      await host.call("SendMessage", request);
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
    say: (text, to) =>
      send({ id: crypto.randomUUID(), mine: true, to, from: "", text, files: [], settled: [], state: "sent" }),
    sayAgain: send,
    stop,
  };
}

function lineOf({ messageId: id, role, parts, metadata }: Message): Line {
  const text = parts.flatMap(({ content }) => (content.case === "text" ? [content.value] : [])).join("\n\n");
  const participant = fromJson(ParticipantSchema, metadata?.["dsh.participant"] ?? {}, LENIENT);
  const between = metadata?.["dsh.between"];
  const files = parts.flatMap(({ content, filename: name }) =>
    content.case === "url" ? [{ url: content.value, name }] : [],
  );
  return {
    id,
    mine: role === Role.USER,
    from: nameOf(participant),
    ...(between !== undefined && { between: fromJson(BetweenSpacesSchema, between, LENIENT) }),
    text,
    files,
    settled: settledIn(parts),
    state: "said",
  };
}

function nameOf({ kind, displayName }: Participant): string {
  return kind === Participant_Kind.SUPERAGENT ? SUPERAGENT : displayName;
}

/** The same in every language. */
export const SUPERAGENT = "SuperAgent";
