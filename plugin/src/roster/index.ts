// Who the person meets: their SuperAgent and the built-in Bots, each of which can lead a Space and work in one.
// Underneath each is an upstream agent preset, made of upstream's own plugins and ours for leading. dsh forgets registered
// presets when it stops, so they are registered on every start.

import type { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import { type Config as Leading, ROLE } from "../leading/index.ts";
import { SUPERAGENT_PRESET } from "../spaces/index.ts";
import { type BotId, BOTS, FORMER_LEAD_PRESET, othersThan, presetOf } from "./bots.ts";
import LEAD from "./lead.md" with { type: "text" };
import SUPERAGENT from "./superagent.md" with { type: "text" };
import WORKER from "./worker.md" with { type: "text" };

/** What only a lead has: asking the person, and handing files to them. */
const FOR_THE_PERSON: PresetDefinition["plugins"] = [
  { id: "ask", name: "@deepseek-ai/dsh-tool-ask-user" },
  { id: "present", name: "@deepseek-ai/dsh-tool-present" },
];

export const name = "dsh-shell:roster";

/** Only a dsh that lets each session choose its preset has it; dsh web does. */
export const inject = ["agentPresets"];

export async function* apply(ctx: Context): AsyncGenerator<() => Promise<void>> {
  const bots = Object.keys(BOTS) as BotId[];
  const former: PresetDefinition = { ...botPreset("general"), id: FORMER_LEAD_PRESET, availability: "hidden" };
  const presets = [superAgent(), ...bots.map(botPreset), former];
  yield* await Promise.all(presets.map((preset) => ctx.agentPresets.register(preset)));
}

function superAgent(): PresetDefinition {
  return {
    id: SUPERAGENT_PRESET,
    name: "SuperAgent",
    description: "Your personal agent: answers, and hands work to Bots",
    plugins: [
      ...basics(SUPERAGENT, { lead: "", member: "", board: false }),
      ...FOR_THE_PERSON,
      { id: "dispatch-bot", name: new URL("agent-tools/dispatch-bot.js", import.meta.url).href },
    ],
  };
}

function botPreset(id: BotId): PresetDefinition {
  const { name: called, covers, instructions, plugins } = BOTS[id];
  const others = othersThan(id);
  const lead = `${LEAD}\nThe members:\n\n${others.map(introduce).join("\n")}`;
  return {
    id: presetOf(id),
    name: called,
    description: covers,
    plugins: [
      ...basics(instructions, { lead, member: WORKER, board: true }),
      ...plugins,
      ...FOR_THE_PERSON,
      ...handingWorkTo(others),
    ],
  };
}

/** Starts these Bots, and talks with them. */
function handingWorkTo(bots: BotId[]): PresetDefinition["plugins"] {
  const allowedAgentPresets = bots.map(presetOf);
  return [
    {
      id: "members",
      name: "@deepseek-ai/dsh-tool-subagent",
      // Without a preset of its own, whoever it starts would be the same Bot again.
      config: { provider: "spawn", agentPreset: allowedAgentPresets[0], allowedAgentPresets },
    },
    { id: "messages", name: "@deepseek-ai/dsh-tool-subagent-control" },
  ];
}

function introduce(id: BotId): string {
  const { name: called, covers } = BOTS[id];
  return `- ${called}: ${covers}. \`agent_preset\`: "${presetOf(id)}", \`name\`: "${id}".`;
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
