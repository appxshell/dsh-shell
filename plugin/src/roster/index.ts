// Who the person meets: their SuperAgent and the built-in Bots, each of which can lead a Space and work in one.
// Underneath each is an upstream agent preset, made of upstream's own plugins and ours for leading. dsh forgets registered
// presets when it stops, so they are registered on every start.

import type { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import { type Config as Leading, ROLE } from "../leading/index.ts";
import { SUPERAGENT_PRESET } from "../spaces/index.ts";
import { BOT_IDS, type BotId, BOTS, FORMER_LEAD_PRESET, othersThan, presetOf } from "./bots.ts";
import LEAD from "./lead.md" with { type: "text" };
import LEARNING from "./learning.md" with { type: "text" };
import ON_TIME from "./on-time.md" with { type: "text" };
import SUPERAGENT from "./superagent.md" with { type: "text" };
import WORKER from "./worker.md" with { type: "text" };

export const name = "dsh-shell:roster";

/** Only a dsh that lets each session choose its preset has it; dsh web does. */
export const inject = ["agentPresets"];

export async function* apply(ctx: Context): AsyncGenerator<() => Promise<void>> {
  const former: PresetDefinition = { ...botPreset("general"), id: FORMER_LEAD_PRESET, availability: "hidden" };
  const presets = [superAgent(), ...BOT_IDS.map(botPreset), former];
  yield* await Promise.all(presets.map((preset) => ctx.agentPresets.register(preset)));
}

function superAgent(): PresetDefinition {
  const lead = `${ON_TIME}\nThe Bots:\n\n${BOT_IDS.map(introduce).join("\n")}`;
  return {
    id: SUPERAGENT_PRESET,
    name: "SuperAgent",
    description: "Your personal agent: answers, and hands work to Bots",
    plugins: [...basics(SUPERAGENT, { lead, member: "", board: false }), ...forLeading(BOT_IDS)],
  };
}

function botPreset(id: BotId): PresetDefinition {
  const { name: called, covers, instructions, plugins } = BOTS[id];
  const others = othersThan(id);
  const lead = `${LEAD}\n${ON_TIME}\nThe Bots you can make a member:\n\n${others.map(introduce).join("\n")}`;
  return {
    id: presetOf(id),
    name: called,
    description: covers,
    plugins: [
      ...basics(`${instructions}\n${LEARNING}`, { lead, member: WORKER, board: true }),
      ...plugins,
      ...forLeading(others),
    ],
  };
}

/**
 * What a lead has: asking the person, handing files to them, putting these Bots to work, and doing things at set times.
 * Members don't get it.
 */
function forLeading(bots: BotId[]): PresetDefinition["plugins"] {
  const allowedAgentPresets = bots.map(presetOf);
  return [
    // The lead goes on without the answer after that, and gets it whenever it comes.
    { id: "ask", name: "@deepseek-ai/dsh-tool-ask-user", config: { mode: "timed", timeout: 120 } },
    { id: "present", name: "@deepseek-ai/dsh-tool-present" },
    {
      id: "members",
      name: "@deepseek-ai/dsh-tool-subagent",
      // Without a preset of its own, whoever it starts would be the same Bot again.
      config: { provider: "spawn", agentPreset: allowedAgentPresets[0], allowedAgentPresets },
    },
    { id: "messages", name: "@deepseek-ai/dsh-tool-subagent-control" },
    { id: "schedules", name: "@deepseek-ai/dsh-tool-schedule" },
  ];
}

function introduce(id: BotId): string {
  const { name: called, inChinese, covers } = BOTS[id];
  return `- ${called} (in Chinese: ${inChinese}): ${covers}. \`agent_preset\`: "${presetOf(id)}", \`name\`: "${id}".`;
}

/** What every agent of ours has. */
function basics(instructions: string, leading: Leading): PresetDefinition["plugins"] {
  return [
    {
      id: "persona",
      name: "@deepseek-ai/dsh-persona",
      // Without `complete`, dsh adds what a coding agent needs to know about dsh itself and its web interface.
      config: { prefix: `${instructions}\n{{${ROLE}}}`, complete: true, includeRuntimeContext: false },
    },
    { id: "leading", name: new URL("leading/index.js", import.meta.url).href, config: leading },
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
