import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import GENERAL from "./general.md" with { type: "text" };
import RESEARCHER from "./researcher.md" with { type: "text" };
import WRITER from "./writer.md" with { type: "text" };

/** A professional role that keeps an agent to one field. */
export interface Bot {
  name: string;
  /** What it goes by in Chinese, simplified and traditional. Our app has the same. */
  inChinese: string;
  /** Its field in one line, which the SuperAgent picks by. */
  covers: string;
  /** Work it is good at, in the words of a person who asks for it. */
  examples: readonly string[];
  /** Its field and how it works there. Whether it leads or is handed work is said apart from this. */
  instructions: string;
  /** The upstream plugins that give it its tools. */
  plugins: PresetDefinition["plugins"];
}

export type BotId = "general" | "researcher" | "writer";

const WEB = { id: "web", name: "@deepseek-ai/dsh-tool-web", config: { fetch: true, searchTimeoutMs: 60_000 } };

/** For the folders that the Space works in, and for what is to be handed over as a file. */
const FILES = [
  { id: "files", name: "@deepseek-ai/dsh-tool-fs", config: { readImage: false, applyPatch: false } },
  { id: "search", name: "@deepseek-ai/dsh-tool-fs-search", config: { sampleOverCapGlobResults: true } },
];

/** The built-in Bots. */
export const BOTS: Readonly<Record<BotId, Bot>> = {
  general: {
    name: "General Bot",
    inChinese: "通用 Bot",
    covers: "Takes on what is in no other Bot's field: planning, sorting things out, explaining",
    examples: ["Plan my move in March", "Which of these three offers fits me best?"],
    instructions: GENERAL,
    plugins: [WEB, ...FILES],
  },
  researcher: {
    name: "Researcher",
    inChinese: "研究员, 研究員",
    covers: "Finds things out on the web and brings back an answer with its sources",
    examples: ["What are the visa rules for Tokyo next week?", "Compare these three vacuum cleaners"],
    instructions: RESEARCHER,
    plugins: [WEB, ...FILES],
  },
  writer: {
    name: "Writer",
    inChinese: "撰稿人",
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

export const BOT_IDS = Object.keys(BOTS) as BotId[];

/** The id of the preset that a Bot runs on. */
export function presetOf(bot: BotId): string {
  return `dsh-shell-bot-${bot}`;
}

/** The Bot that runs on a preset, when it is one of ours. */
export function botOn(preset: string | null): BotId | undefined {
  return preset === FORMER_LEAD_PRESET ? "general" : BOT_IDS.find((id) => presetOf(id) === preset);
}

/** The Bot that a lead started under this name, which is the Bot's own, or that and a number. */
export function botCalled(name: string): BotId | undefined {
  return BOT_IDS.find((id) => name === id || name.startsWith(`${id}-`));
}

/** What a Bot is called. One that an older or newer version of the plugin knew goes by its id. */
export function botName(id: string): string {
  return BOT_IDS.includes(id as BotId) ? BOTS[id as BotId].name : id;
}

/** Whom a Bot that leads can hand work to. */
export function othersThan(lead: BotId): BotId[] {
  return BOT_IDS.filter((id) => id !== lead);
}
