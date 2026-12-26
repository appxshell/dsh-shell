// Who the person meets: their SuperAgent and the built-in Bots. Underneath each is an upstream agent preset, made of
// upstream's own plugins. dsh forgets registered presets when it stops, so they are registered on every start.

import type { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import { type Bot, type BotId, BOTS, presetOf } from "./bots.ts";
import SUPERAGENT from "./superagent.md" with { type: "text" };
import WORKER from "./worker.md" with { type: "text" };

/** The preset of the conversation's session. */
export const SUPERAGENT_PRESET = "dsh-shell-superagent";

export const name = "dsh-shell:roster";

/** Only a dsh that lets each session choose its preset has it; dsh web does. */
export const inject = ["agentPresets"];

export async function* apply(ctx: Context): AsyncGenerator<() => Promise<void>> {
  const bots = Object.keys(BOTS) as BotId[];
  const presets = [superAgent(), ...bots.map((id) => botPreset(id, BOTS[id]))];
  yield* await Promise.all(presets.map((preset) => ctx.agentPresets.register(preset)));
}

function superAgent(): PresetDefinition {
  return {
    id: SUPERAGENT_PRESET,
    name: "SuperAgent",
    description: "Your personal agent: answers, and hands work to Bots",
    plugins: [
      ...basics(SUPERAGENT),
      { id: "ask", name: "@deepseek-ai/dsh-tool-ask-user" },
      { id: "dispatch-bot", name: new URL("agent-tools/dispatch-bot.js", import.meta.url).href },
    ],
  };
}

function botPreset(id: BotId, bot: Bot): PresetDefinition {
  return {
    id: presetOf(id),
    name: bot.name,
    description: bot.covers,
    plugins: [...basics(`${bot.instructions}\n${WORKER}`), ...bot.plugins],
  };
}

/** What every agent of ours has. */
function basics(instructions: string): PresetDefinition["plugins"] {
  return [
    {
      id: "persona",
      name: "@deepseek-ai/dsh-persona",
      // Without `complete`, dsh adds what a coding agent needs to know about dsh itself and its web interface.
      config: { prefix: instructions, complete: true, includeRuntimeContext: false },
    },
    // The person doesn't know about dsh's working folder, so the agent needn't either.
    { id: "folder", name: "@deepseek-ai/dsh-working-directory-context", config: { required: false } },
    { id: "tools", name: "@deepseek-ai/dsh-tool-registry-native" },
    { id: "time", name: "@deepseek-ai/dsh-time-context" },
    {
      id: "compaction",
      name: "cordis:group",
      group: true,
      isolate: { compaction: true },
      config: [{ id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" }],
    },
  ];
}
