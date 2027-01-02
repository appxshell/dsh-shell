// The Bots of this dsh: those that come with the plugin, and those that the person has made, which dsh's storage keeps. All
// of them are registered as presets of dsh's. One that is put away can't be picked any more, and goes on where it is.

import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

import {
  type Bot as Told,
  type BotDraft,
  BotDraftSchema,
  type Bots,
  BotSchema,
  BotsSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import type { Domain, DomainFacility, DomainSpec } from "@deepseek-ai/dsh-storage-domain";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import * as z from "zod";

import { version } from "../../package.json";
import { type Bot, botAt, type BotId, botIds, FILES, isBuiltIn, know, knownIds, presetOf, WEB } from "./bots.ts";
import OWN from "./own.md" with { type: "text" };
import type { Draft } from "./tools.ts";

const OWN_BOTS = {
  name: "dsh_shell_bots",
  version: 1,
  layout: "per-record",
  tables: {
    bots: {
      valueSchema: z.object({
        name: z.string(),
        covers: z.string(),
        examples: z.array(z.string()),
        instructions: z.string(),
        archived: z.boolean(),
      }),
    },
  },
} as const satisfies DomainSpec;

/** The most characters that each can have. Names and fields are before every lead in every conversation. */
const LONGEST = { name: 40, covers: 200, example: 200, instructions: 8000 };
const MOST_EXAMPLES = 5;

/** Without a hyphen: what comes after one numbers the agents that a lead starts. */
const ID = /^bot[0-9a-f]{8}$/;

export class Roster {
  /** Says `change` with all of them when one is new or different. */
  readonly changes = new EventEmitter<{ change: [Bots] }>();

  readonly #domain: Domain<typeof OWN_BOTS>;
  /** Registers a Bot as a preset, which then is one for as long as dsh runs. */
  readonly #register: (id: BotId) => Promise<void>;

  private constructor(domain: Domain<typeof OWN_BOTS>, register: (id: BotId) => Promise<void>) {
    this.#domain = domain;
    this.#register = register;
  }

  static async open(storage: DomainFacility, register: (id: BotId) => Promise<void>): Promise<Roster> {
    const roster = new Roster(await storage.open(OWN_BOTS), register);
    for (const [id, kept] of roster.#domain.table("bots").entries()) know(id, { ...kept, plugins: [WEB, ...FILES] });
    return roster;
  }

  /** The built-in ones first, then the person's. */
  all(): Bots {
    return create(BotsSchema, { bots: knownIds().flatMap((id) => this.#told(id) ?? []) });
  }

  /** Changes one of the person's, or makes the one that a draft was for, or a new one. */
  async save(draft: BotDraft): Promise<Told> {
    const id = draft.botId === "" ? newId() : draft.botId;
    const before = botAt(id);
    if (before === undefined ? !ID.test(id) : isBuiltIn(id)) throw invalid(`The Bot "${id}" can't be changed`);
    const { name, covers, examples, instructions } = checked(draft);
    const { archived = false } = before ?? {};
    if (!archived) onlyOneCalled(name, id);
    return this.#keep(id, { name, covers, examples, instructions, archived }, before === undefined);
  }

  /** Puts one of the person's away, or takes it out again. */
  async archive(id: string, archived: boolean): Promise<Told> {
    const bot = botAt(id);
    if (bot === undefined || isBuiltIn(id)) throw invalid(`The Bot "${id}" can't be put away`);
    const { name, covers, examples, instructions } = bot;
    if (!archived) onlyOneCalled(name, id);
    return this.#keep(id, { name, covers, examples: [...examples], instructions, archived }, false);
  }

  /** What the SuperAgent has thought of, for the person to look over and save. */
  draft(draft: Draft): BotDraft {
    return create(BotDraftSchema, { botId: newId(), ...checked(draft) });
  }

  /** The presets of those that this Bot can hand work to. None is left out for the SuperAgent. */
  presetsFor(lead: BotId | undefined): string[] {
    return others(lead).map(presetOf);
  }

  /** The same, as the lead is told of them. */
  introducedTo(lead: BotId | undefined): string {
    const list = others(lead).map((id) => {
      const { name = id, covers = "" } = botAt(id) ?? {};
      return `- ${name}: ${covers}. \`agent_preset\`: "${presetOf(id)}", \`name\`: "${id}".`;
    });
    return `The Bots that you can hand work to:\n\n${list.join("\n")}`;
  }

  /** Who one of the person's is, as it is told itself. */
  instructionsOf(id: BotId): string {
    const { name = id, covers = "", instructions = "" } = botAt(id) ?? {};
    const who = `You are ${name}, a Bot of DSH Shell that the person has made. Your field: ${covers}`;
    const how = instructions === "" ? [] : [`How the person wants you to work:\n\n${instructions}`];
    return [who, ...how, OWN].join("\n\n");
  }

  close(): Promise<void> {
    return this.#domain.close();
  }

  async #keep(id: BotId, kept: Omit<Bot, "plugins"> & { examples: string[]; archived: boolean }, isNew: boolean) {
    await this.#domain.table("bots").put(id, kept);
    know(id, { ...kept, plugins: [WEB, ...FILES] });
    if (isNew) await this.#register(id);
    this.changes.emit("change", this.all());
    const told = this.#told(id);
    if (told === undefined) throw new Error("The Bot is gone");
    return told;
  }

  #told(id: BotId): Told | undefined {
    const bot = botAt(id);
    if (bot === undefined) return undefined;
    const { name, covers: description, examples, instructions, archived = false } = bot;
    const skills = [{ id, name, description, examples: [...examples] }];
    const card = { name, description, version, skills };
    const builtIn = isBuiltIn(id);
    return create(BotSchema, { id, card, builtIn, instructions: builtIn ? "" : instructions, archived });
  }
}

const others = (lead: BotId | undefined) => botIds().filter((id) => id !== lead);

const newId = () => `bot${randomUUID().slice(0, 8)}`;

/** In the form it is kept in, if it can be. */
function checked(draft: Draft): Draft {
  const line = (text: string) => text.trim().replaceAll(/\s+/g, " ");
  const name = line(draft.name);
  const covers = line(draft.covers);
  const examples = draft.examples.map(line).filter((example) => example !== "");
  const instructions = draft.instructions.trim();
  if (name === "" || name.length > LONGEST.name) {
    throw invalid(`A Bot has a name of ${LONGEST.name} characters at most`);
  }
  if (covers === "" || covers.length > LONGEST.covers) {
    throw invalid(`What a Bot covers is said in ${LONGEST.covers} characters at most`);
  }
  if (examples.length > MOST_EXAMPLES || examples.some(({ length }) => length > LONGEST.example)) {
    throw invalid(`A Bot has ${MOST_EXAMPLES} examples at most, of ${LONGEST.example} characters at most`);
  }
  if (instructions.length > LONGEST.instructions) {
    throw invalid(`How a Bot works is said in ${LONGEST.instructions} characters at most`);
  }
  return { name, covers, examples, instructions };
}

/** Or nobody could tell which one is meant. */
function onlyOneCalled(name: string, id: BotId): void {
  if (botIds().some((other) => other !== id && botAt(other)?.name === name)) {
    throw invalid(`There is a Bot called "${name}" already`);
  }
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
