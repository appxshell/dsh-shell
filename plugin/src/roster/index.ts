// Who the person meets: their SuperAgent, the built-in Bots, and the Bot that leads a Space. Underneath each is an
// upstream agent preset, made of upstream's own plugins. dsh forgets registered presets when it stops, so they are
// registered on every start.

import type { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import { type BotLedSpace, SPACE, SUPERAGENT_PRESET } from "../spaces/index.ts";
import { type Bot, type BotId, BOTS, presetOf } from "./bots.ts";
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
  const presets = [superAgent(), ...bots.map((id) => botPreset(id, BOTS[id])), leadPreset(SPACE)];
  yield* await Promise.all(presets.map((preset) => ctx.agentPresets.register(preset)));
}

function superAgent(): PresetDefinition {
  return {
    id: SUPERAGENT_PRESET,
    name: "SuperAgent",
    description: "Your personal agent: answers, and hands work to Bots",
    plugins: [
      ...basics(SUPERAGENT),
      ...FOR_THE_PERSON,
      { id: "dispatch-bot", name: new URL("agent-tools/dispatch-bot.js", import.meta.url).href },
      teamMode(false),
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

/** The Bot that leads a Space: the same Bot, with what it takes to run the members. */
function leadPreset({ preset, name: called, about, lead, members }: BotLedSpace): PresetDefinition {
  const { instructions, plugins } = BOTS[lead];
  const [first] = members;
  return {
    id: preset,
    name: called,
    description: about,
    plugins: [
      ...basics(`${instructions}\n${LEAD}\nThe members:\n\n${members.map(introduce).join("\n")}\n`),
      ...plugins,
      ...FOR_THE_PERSON,
      {
        id: "members",
        name: "@deepseek-ai/dsh-tool-subagent",
        // Without a preset of its own, a member would be another lead.
        config: { provider: "spawn", agentPreset: presetOf(first), allowedAgentPresets: members.map(presetOf) },
      },
      { id: "messages", name: "@deepseek-ai/dsh-tool-subagent-control" },
      teamMode(true),
    ],
  };
}

function teamMode(enabled: boolean): PresetDefinition["plugins"][number] {
  return { id: "team-mode", name: new URL("spaces/team-mode.js", import.meta.url).href, config: { enabled } };
}

function introduce(id: BotId): string {
  const { name: called, covers } = BOTS[id];
  return `- ${called}: ${covers}. \`agent_preset\`: "${presetOf(id)}", \`name\`: "${id}".`;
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
