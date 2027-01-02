// Who the person meets: their SuperAgent and the Bots, each of which can lead a Space and work in one. Underneath each is an
// upstream agent preset, made of upstream's own plugins and ours for leading. dsh forgets registered presets when it
// stops, so they are registered on every start.

import type { Context } from "@deepseek-ai/cordis";
import type { AgentPresetRegistry, PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";
import type { DomainFacility } from "@deepseek-ai/dsh-storage-domain";

import { type Config as Leading, ROLE } from "../leading/index.ts";
import { SUPERAGENT_PRESET } from "../spaces/index.ts";
import { botAt, type BotId, FORMER_LEAD_PRESET, isBuiltIn, knownIds, presetOf } from "./bots.ts";
import LEAD from "./lead.md" with { type: "text" };
import LEARNING from "./learning.md" with { type: "text" };
import ON_TIME from "./on-time.md" with { type: "text" };
import { Roster } from "./roster.ts";
import SUPERAGENT from "./superagent.md" with { type: "text" };
import { SERVICE, WHO } from "./tools.ts";
import WORKER from "./worker.md" with { type: "text" };

export const name = "dsh-shell:roster";

/** Only a dsh that lets each session choose its preset has it; dsh web does. */
export const inject = ["agentPresets", "storageDomain"];

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const storage: DomainFacility = ctx.storageDomain;
  const registry: AgentPresetRegistry = ctx.agentPresets;
  const registered: (() => Promise<void>)[] = [];
  const register = async (preset: PresetDefinition) => void registered.push(await registry.register(preset));
  const roster = await Roster.open(storage, (id) => register(botPreset(id)));
  // The presets ask it for the Bots.
  ctx.provide(SERVICE, roster);
  const former: PresetDefinition = { ...botPreset("general"), id: FORMER_LEAD_PRESET, availability: "hidden" };
  await Promise.all([superAgent(), ...knownIds().map(botPreset), former].map(register));
  return async () => {
    await Promise.all(registered.map((unregister) => unregister()));
    await roster.close();
  };
}

function superAgent(): PresetDefinition {
  return {
    id: SUPERAGENT_PRESET,
    name: "SuperAgent",
    description: "Your personal agent: answers, and hands work to Bots",
    plugins: [...basics(SUPERAGENT, { lead: ON_TIME, member: "", board: false }), ...FOR_LEADING],
  };
}

function botPreset(id: BotId): PresetDefinition {
  const bot = botAt(id);
  if (bot === undefined) throw new Error(`There is no Bot "${id}"`);
  const { name: called, covers, instructions, plugins, archived } = bot;
  // What the person has written can change, and have double braces in it.
  const who = isBuiltIn(id) ? instructions : `{{${WHO}}}`;
  return {
    id: presetOf(id),
    name: called,
    description: covers,
    ...(archived === true && { availability: "hidden" }),
    plugins: [
      ...basics(`${who}\n${LEARNING}`, { bot: id, lead: `${LEAD}\n${ON_TIME}`, member: WORKER, board: true }),
      ...plugins,
      ...FOR_LEADING,
    ],
  };
}

/**
 * What a lead has beside the tools that `leading` brings: asking the person, handing files to them, writing to the Bots
 * at work, and doing things at set times. Members don't get it.
 */
const FOR_LEADING: PresetDefinition["plugins"] = [
  // The lead goes on without the answer after that, and gets it whenever it comes.
  { id: "ask", name: "@deepseek-ai/dsh-tool-ask-user", config: { mode: "timed", timeout: 120 } },
  { id: "present", name: "@deepseek-ai/dsh-tool-present" },
  { id: "messages", name: "@deepseek-ai/dsh-tool-subagent-control" },
  { id: "schedules", name: "@deepseek-ai/dsh-tool-schedule" },
];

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
