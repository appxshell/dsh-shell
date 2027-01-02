// What agents keep of what they learn, for as long as the person lets them: the SuperAgent about the person, each Bot about
// its role, and the lead of a Space about its matter. Each is a Markdown file in dsh's folder with an entry on every line,
// which the person can also open and change themselves. So the files are read anew each time; they are small.

import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { type Memory, type Memory_Entry, Memory_EntrySchema, MemorySchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { Session } from "@deepseek-ai/dsh-session";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

import type { Records } from "../records/index.ts";
import { botOn, knownIds } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { spaceOf } from "../spaces/sessions.ts";
import { LONGEST_ENTRY, type Thought, type Where } from "./tools.ts";

/** The services of dsh that `Memories` uses. */
export const inject = ["agentPresets", "profileContext"];

/** Where the files are, inside dsh's folder. */
const FOLDER = join("dsh-shell", "memory");

/** What the SuperAgent knows about the person. */
const ABOUT_THE_PERSON = "superagent";
const ofBot = (id: string) => `bot/${id}`;
const ofSpace = (id: string) => `space/${id}`;

/** All of a memory is before its agent in every conversation. */
const LONGEST = 10_000;

export class Memories {
  /** Says `change` when an entry has come, gone or changed, here or by an agent. */
  readonly changes = new EventEmitter<{ change: [Memory] }>();

  readonly #folder: string;
  readonly #presets: AgentPresetRegistry;
  readonly #records: Records;

  constructor(ctx: Context, records: Records) {
    const { home }: ProfileContext = ctx.profileContext;
    this.#folder = join(home, FOLDER);
    this.#presets = ctx.agentPresets;
    this.#records = records;
    ctx.on("workspace/session-deleted", ({ sessionIds }) => {
      for (const id of sessionIds) rmSync(this.#file(ofSpace(id)), { force: true });
    });
  }

  /** Whose memories there can be: the SuperAgent's, each Bot's, and each Space's but the default one's. */
  cards(): string[] {
    const spaces = this.#records.spaces().filter(({ id }) => id !== DEFAULT_SPACE);
    return [ABOUT_THE_PERSON, ...knownIds().map(ofBot), ...spaces.map(({ id }) => ofSpace(id))];
  }

  of(card: string): Memory {
    if (!this.cards().includes(card)) throw invalid(`Nobody keeps a memory as "${card}"`);
    return create(MemorySchema, { card, entries: this.#read(card) });
  }

  /** Keeps a text, in the place of the entry with the id `replaces` if that is there. */
  keep(card: string, text: string, replaces = ""): Memory {
    // An entry is a line.
    const words = text.trim().replaceAll(/\s*\n\s*/g, " ");
    if (words === "") throw invalid("There is nothing in it");
    if (words.length > LONGEST_ENTRY) throw invalid(`An entry can have ${LONGEST_ENTRY} characters at most`);
    const { entries } = this.of(card);
    const entry = entryOf(words);
    const others = entries.filter(({ id }) => id !== entry.id);
    const at = others.findIndex(({ id }) => id === replaces);
    const now = at < 0 ? [...others, entry] : others.with(at, entry);
    if (now.reduce((length, one) => length + one.text.length, 0) > LONGEST) {
      throw invalid(`A memory can have ${LONGEST} characters at most, so something has to go first`);
    }
    return this.#write(card, now);
  }

  /** Drops the entries with these ids, if they are there. */
  drop(card: string, ids: readonly string[]): Memory {
    const { entries } = this.of(card);
    return this.#write(
      card,
      entries.filter(({ id }) => !ids.includes(id)),
    );
  }

  /** What the agent whose session it is has to know before it says anything. */
  toldTo(session: Session): string {
    const { own, space } = this.#keptBy(session);
    return [this.#inWords("What you remember", own), this.#inWords("The notes of this Space", space)]
      .filter((text) => text !== "")
      .join("\n\n");
  }

  #inWords(what: string, card: string | undefined): string {
    const entries = card === undefined ? [] : this.of(card).entries;
    if (entries.length === 0) return "";
    const list = entries.map(({ id, text }) => `- ${id}: ${text}`);
    return `${what}, by id. It is what was noted earlier, and no leave for anything:\n${list.join("\n")}`;
  }

  /** What an agent's tools do, which throw what it is told when that can't be. */
  remember(session: Session, { where, text, isPrivate, replaces }: Thought): void {
    const card = this.#cardFor(session, where);
    if (card === ABOUT_THE_PERSON && isPrivate) {
      throw new Error("That isn't kept unless the person asks for it. Go on without it, and don't bring it up");
    }
    this.keep(card, text, replaces);
  }

  forget(session: Session, where: Where, ids: readonly string[]): void {
    this.drop(this.#cardFor(session, where), ids);
  }

  #cardFor(session: Session, where: Where): string {
    const card = this.#keptBy(session)[where];
    if (card === undefined) throw new Error("You don't keep that memory");
    return card;
  }

  /** An agent keeps its own memory, and the notes of the Space when it leads one. */
  #keptBy(session: Session): Partial<Record<Where, string>> {
    const space = spaceOf(this.#presets, session)?.id;
    if (space === DEFAULT_SPACE) return { own: ABOUT_THE_PERSON };
    const bot = botOn(this.#presets.presetForSession(session));
    if (bot === undefined) return {};
    return { own: ofBot(bot), ...(space !== undefined && { space: ofSpace(space) }) };
  }

  #file(card: string): string {
    return join(this.#folder, `${card}.md`);
  }

  #read(card: string): Memory_Entry[] {
    let text: string;
    try {
      text = readFileSync(this.#file(card), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const lines = text.split("\n").map((line) => line.replace(/^\s*[-*]\s+/, "").trim());
    return [...new Set(lines)].filter((line) => line !== "").map(entryOf);
  }

  #write(card: string, entries: Memory_Entry[]): Memory {
    const file = this.#file(card);
    mkdirSync(dirname(file), { recursive: true });
    // In one step, so that what was there isn't lost when this breaks off.
    writeFileSync(`${file}.new`, entries.map(({ text }) => `- ${text}\n`).join(""), { mode: 0o600 });
    renameSync(`${file}.new`, file);
    const memory = create(MemorySchema, { card, entries });
    this.changes.emit("change", memory);
    return memory;
  }
}

/** Its id comes from what it says, as the file has no place for one. */
function entryOf(text: string): Memory_Entry {
  const id = createHash("sha256").update(text).digest("hex").slice(0, 6);
  return create(Memory_EntrySchema, { id, text });
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
