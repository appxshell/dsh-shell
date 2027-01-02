// What the agents remember: read when a page with it opens, followed from then on, and corrected.

import {
  DeleteMemoryRequestSchema,
  EditMemoryRequestSchema,
  ListMemoryResponseSchema,
  type Memory,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { cleanup, effect, signal } from "nsh";
import { t } from "nsh/i18n";

import { type Followed, LENIENT } from "../connection/follow";
import type { Connection, Request } from "../connection/index";
import { botName } from "../spaces/bots";
import { nameIn } from "../spaces/SpaceList";

/** Whose memory is which, by the cards that the protocol has for them. */
export const ABOUT_THE_PERSON = "superagent";
const BOT = "bot/";
const SPACE = "space/";
export const ofSpace = (id: string) => SPACE + id;
export const ofBot = (id: string) => BOT + id;
export const isBots = (card: string) => card.startsWith(BOT);
export const isSpaces = (card: string) => card.startsWith(SPACE);

/** The most characters that an entry can have. */
export const LONGEST_ENTRY = 500;

/** What the app calls a memory. */
export function memoryName(followed: Followed, card: string): string {
  if (isBots(card)) return t("memory.of_bot", { bot: botName(followed, card.slice(BOT.length)) });
  if (isSpaces(card)) {
    return t("memory.of_space", { space: nameIn(followed, card.slice(SPACE.length)) || t("spaces.untitled") });
  }
  return t("memory.about_you");
}

/** The accessors are tracked where they are read. */
export interface Memories {
  /** Every one that has something in it. `undefined` until they have been read. */
  all: () => Memory[] | undefined;
  /** What this one has. */
  entries: (card: string) => Memory["entries"];
  /** Why they can't be read, when they can't. */
  trouble: () => unknown;
}

/** Belongs to the component that calls it, and ends with it. */
export function memoriesOf({ host, opened, onMemory }: Followed): Memories {
  const all = signal<Memory[] | undefined>(undefined);
  const trouble = signal<unknown>(undefined);
  const read = async (stream: number) => {
    try {
      const answer = fromJson(ListMemoryResponseSchema, await host.call("ListMemory", {}), LENIENT);
      if (opened() !== stream) return;
      all.set(answer.memories);
      trouble.set(undefined);
    } catch (error) {
      if (opened() === stream) trouble.set(error);
    }
  };
  effect(() => {
    const stream = opened();
    if (stream > 0) void read(stream);
  });
  cleanup(
    onMemory((memory) => {
      const others = (all() ?? []).filter(({ card }) => card !== memory.card);
      all.set(memory.entries.length > 0 ? [...others, memory] : others);
    }),
  );
  return { all, trouble, entries: (card) => all()?.find((memory) => memory.card === card)?.entries ?? [] };
}

// What comes of these is told to everyone who follows the host, this page too.

export async function keepEntry(host: Connection, entry: MessageInitShape<typeof EditMemoryRequestSchema>) {
  const request = create(EditMemoryRequestSchema, entry);
  await host.call("EditMemory", toJson(EditMemoryRequestSchema, request) as Request);
}

export async function dropEntries(host: Connection, card: string, entryIds: string[]) {
  const request = create(DeleteMemoryRequestSchema, { card, entryIds });
  await host.call("DeleteMemory", toJson(DeleteMemoryRequestSchema, request) as Request);
}
