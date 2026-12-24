import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import RESEARCHER from "./researcher.md" with { type: "text" };

/** A professional role that keeps an agent to one field. */
export interface Bot {
  name: string;
  /** Its field in one line, which the SuperAgent picks by. */
  covers: string;
  /** Work it is good at, in the words of a person who asks for it. */
  examples: readonly string[];
  instructions: string;
  /** The upstream plugins that give it its tools. */
  plugins: PresetDefinition["plugins"];
}

export type BotId = "researcher";

/** The built-in Bots. */
export const BOTS: Readonly<Record<BotId, Bot>> = {
  researcher: {
    name: "Researcher",
    covers: "Finds things out on the web and brings back an answer with its sources",
    examples: ["What are the visa rules for Tokyo next week?", "Compare these three vacuum cleaners"],
    instructions: RESEARCHER,
    plugins: [{ id: "web", name: "@deepseek-ai/dsh-tool-web", config: { fetch: true, searchTimeoutMs: 60_000 } }],
  },
};

/** The id of the preset that a Bot runs on. */
export function presetOf(bot: BotId): string {
  return `dsh-shell-bot-${bot}`;
}
