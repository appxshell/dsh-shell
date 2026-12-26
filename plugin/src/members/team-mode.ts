// Team mode, which gives a Space the task board that its lead and members share. Upstream leaves it off in new sessions.
//
// Only the presets of leads have this plugin, as a file of its own, because dsh loads a preset's plugins by address.

import type { Context } from "@deepseek-ai/cordis";
import type { Agent, AgentStatus } from "@deepseek-ai/dsh-agent";
import type { TeamService } from "@deepseek-ai/dsh-agent-team";

export const name = "dsh-shell:team-mode";
export const inject = ["agentTeams"];

export function apply(ctx: Context): void {
  const teams: TeamService = ctx.agentTeams;
  // The session can still change its preset until its first turn. This comes right before one, and before the lead's
  // tools are gathered for it.
  ctx.on("agent/status", ({ agent, status }: { agent: Agent; status: AgentStatus }) => {
    if (status !== "running" || agent.session.header.origin === "subagent") return;
    teams.setEnabled(agent, true).catch((error: unknown) => {
      ctx.logger.error("This Space has no task board, because Team mode can't be switched on", error);
    });
  });
}
