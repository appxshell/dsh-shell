import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import GENERAL from "./general.md" with { type: "text" };
import RESEARCHER from "./researcher.md" with { type: "text" };
import WRITER from "./writer.md" with { type: "text" };

/** A professional role that keeps an agent to one field. */
export interface Bot {
  name: string;
  /** Its field in one line, which the SuperAgent picks by. */
  covers: string;
  /** Work it is good at, in the words of a person who asks for it. */
  examples: readonly string[];
  /** Its field and how it works there. Whether it leads or is handed work is said apart from this. */
  instructions: string;
  /** The upstream plugins that give it its tools. */
  plugins: PresetDefinition["plugins"];
  /** The person has put it away. Where it is at work it goes on, and nobody picks it any more. */
  archived?: boolean;
}

/** The same in every Space and after every start. */
export type BotId = string;

export const WEB = { id: "web", name: "@deepseek-ai/dsh-tool-web", config: { fetch: true, searchTimeoutMs: 60_000 } };

/** For the folders that the Space works in, and for what is to be handed over as a file. */
export const FILES = [
  { id: "files", name: "@deepseek-ai/dsh-tool-fs", config: { readImage: false, applyPatch: false } },
  { id: "search", name: "@deepseek-ai/dsh-tool-fs-search", config: { sampleOverCapGlobResults: true } },
];

/** Those that come with the plugin. */
const BUILT_IN: Readonly<Record<string, Bot>> = {
  general: {
    name: "General Bot",
    covers: "Takes on what is in no other Bot's field: planning, sorting things out, explaining",
    examples: ["Plan my move in March", "Which of these three offers fits me best?"],
    instructions: GENERAL,
    plugins: [WEB, ...FILES],
  },
  researcher: {
    name: "Researcher",
    covers: "Finds things out on the web and brings back an answer with its sources",
    examples: ["What are the visa rules for Tokyo next week?", "Compare these three vacuum cleaners"],
    instructions: RESEARCHER,
    plugins: [WEB, ...FILES],
  },
  writer: {
    name: "Writer",
    covers: "Drafts, rewrites, shortens and translates texts from the facts it is given, as a file when that suits",
    examples: ["Write an invitation to our street party", "Make this mail shorter and kinder"],
    instructions: WRITER,
    plugins: FILES,
  },
};

/**
 * What the lead of every Space ran on before each Bot could lead. dsh never changes the preset of a session that has
 * begun, so those Spaces need it to go on: with the General Bot, which led them all.
 */
export const FORMER_LEAD_PRESET = "dsh-shell-space";

/** All that there are in this dsh, by their ids. `Roster` adds the person's own. */
const bots = new Map<BotId, Bot>(Object.entries(BUILT_IN));

/** Only `Roster` tells of one, when it is new or different. */
export const know = (id: BotId, bot: Bot) => void bots.set(id, bot);

export const botAt = (id: BotId): Bot | undefined => bots.get(id);
export const isBuiltIn = (id: BotId): boolean => Object.hasOwn(BUILT_IN, id);
/** Also those that are put away. */
export const knownIds = (): BotId[] => [...bots.keys()];
/** Those that can be picked. */
export const botIds = (): BotId[] => knownIds().filter((id) => botAt(id)?.archived !== true);

const PRESET = "dsh-shell-bot-";

/** The id of the preset that a Bot runs on. */
export const presetOf = (bot: BotId): string => PRESET + bot;

/** The Bot that runs on a preset, when it is one of ours. */
export function botOn(preset: string | null): BotId | undefined {
  if (preset === FORMER_LEAD_PRESET) return "general";
  const id = preset?.startsWith(PRESET) === true ? preset.slice(PRESET.length) : "";
  return bots.has(id) ? id : undefined;
}

/** The Bot that a lead started under this name, which is the Bot's own, or that and a number. */
export function botCalled(name: string): BotId | undefined {
  return knownIds().find((id) => name === id || name.startsWith(`${id}-`));
}

/** What a Bot is called. One that an older or newer version of the plugin knew goes by its id. */
export const botName = (id: BotId): string => botAt(id)?.name ?? id;
