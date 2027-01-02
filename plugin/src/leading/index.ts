// Leading is a capability that every Bot has. A Bot runs on one preset, whether it leads a Space or works for the one that
// does, and here each of its agents is told which it is, before its first turn.
//
// It is a row in every preset of ours, and a file of its own, because dsh loads a preset's plugins by address.

import type { Context } from "@deepseek-ai/cordis";
import type { Agent, AgentStatus } from "@deepseek-ai/dsh-agent";
import type { TeamService } from "@deepseek-ai/dsh-agent-team";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import type { ToolsService } from "@deepseek-ai/dsh-tools";

import { offerDelivery, SEND_TO_SPACE } from "../delivery/tool.ts";
import { offerMemory } from "../memory/tools.ts";
import { offerBots, SERVICE as ROSTER } from "../roster/tools.ts";
import { FOR_LEADS as FOR_TIMING, FOR_NOBODY, tieSchedules } from "../schedules/tools.ts";

/** What a preset's instructions have in double braces where its agent is to read how it works here. */
export const ROLE = "dsh_shell_role";

/** What only leads have: the tools that the roster gives a preset for it, and our own. */
const FOR_LEADS = [
  "ask_user_question",
  "present",
  "subagent",
  "send_message",
  "interrupt_agent",
  "list_agents",
  "wait_agent",
  SEND_TO_SPACE,
  ...FOR_TIMING,
];

export const name = "dsh-shell:leading";
export const inject = ["agentTeams", "loader", ROSTER, "systemPrompt", "tools"];

export interface Config {
  /** The Bot whose preset it is. None for the SuperAgent's. */
  bot?: string;
  /** How to lead, for the agent of a Space's own session. */
  lead: string;
  /** How to work for a lead, for one that a lead has started. */
  member: string;
  /** Whether a lead shares a task board with its members, which is upstream's Team mode. */
  board: boolean;
}

export async function apply(ctx: Context, { bot, lead, member, board }: Config): Promise<void> {
  const teams: TeamService = ctx.agentTeams;
  const prompt: SystemPrompt = ctx.systemPrompt;
  prompt.variable(ROLE, ({ agent }) => (agent !== undefined && leads(agent) ? lead : member));

  offerDelivery(ctx);
  tieSchedules(ctx);
  // Members have a memory too: what a Bot learns is its own, wherever it works.
  offerMemory(ctx);

  ctx.on("agent/created", ({ agent }: { agent: Agent }) => {
    const own: { tools: ToolsService; systemPrompt: SystemPrompt } = agent.ctx;
    own.tools.restrict({ deny: leads(agent) ? FOR_NOBODY : [...FOR_LEADS, ...FOR_NOBODY] });
    if (leads(agent)) return;
    // Upstream tells every agent here to report with `send_message`. A member's last message is its report.
    own.systemPrompt.context({ name: "subagent:identity", order: 0, text: "" });
  });

  // The session can still change its preset until its first turn. This comes right before one, and before the agent's
  // tools are gathered for it. The person can also switch Team mode on for all new sessions in dsh's own interface.
  ctx.on("agent/status", ({ agent, status }: { agent: Agent; status: AgentStatus }) => {
    if (status !== "running" || !leads(agent)) return;
    teams.setEnabled(agent, board).catch((error: unknown) => {
      ctx.logger.error(`Team mode can't be switched ${board ? "on" : "off"} for this Space`, error);
    });
  });

  // Last, as the tool for it has to be loaded first.
  await offerBots(ctx, bot, leads);
}

function leads({ session }: Agent): boolean {
  return session.header.origin !== "subagent";
}
