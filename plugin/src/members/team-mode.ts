// Team mode, which gives a Space that a Bot leads the task board it shares with its members. The person can switch it on or off for
// all new sessions in dsh's own interface, so the presets of Spaces say themselves which it is.
//
// Only those presets have this plugin, as a file of its own, because dsh loads a preset's plugins by address.

import type { Context } from "@deepseek-ai/cordis";
import type { Agent, AgentStatus } from "@deepseek-ai/dsh-agent";
import type { TeamService } from "@deepseek-ai/dsh-agent-team";

export const name = "dsh-shell:team-mode";
export const inject = ["agentTeams"];

export interface Config {
  /** Off in the default Space, where work goes to Bots and there is no board. On in every other. */
  enabled: boolean;
}

export function apply(ctx: Context, { enabled }: Config): void {
  const teams: TeamService = ctx.agentTeams;
  // The session can still change its preset until its first turn. This comes right before one, and before the agent's
  // tools are gathered for it.
  ctx.on("agent/status", ({ agent, status }: { agent: Agent; status: AgentStatus }) => {
    if (status !== "running" || agent.session.header.origin === "subagent") return;
    teams.setEnabled(agent, enabled).catch((error: unknown) => {
      ctx.logger.error(`Team mode can't be switched ${enabled ? "on" : "off"} for this Space`, error);
    });
  });
}
