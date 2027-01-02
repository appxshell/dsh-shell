// Who works for the lead of a Space: the Bots that the person puts there and takes out again, and those that the lead
// brings in itself. Upstream keeps no such list, only the subagents that a lead has started.

import { randomUUID } from "node:crypto";

import type { Space } from "@appxshell/dsh-protocol/dsh";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { SessionId } from "@deepseek-ai/dsh-session";
import type { SubagentRuntime } from "@deepseek-ai/dsh-subagent";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";

import type { Records } from "../records/index.ts";
import { type BotId, botName, botOn, BOTS, presetOf } from "../roster/bots.ts";
import { spaceOf } from "./sessions.ts";

/** The services of dsh that `Members` uses. */
export const inject = ["agentPresets", "subagents"];

export class Members {
  readonly #ctx: Context;
  readonly #records: Records;
  /** The sessions of those that are only being put into their Space, which is no work yet. */
  readonly #joining = new Set<string>();

  constructor(ctx: Context, records: Records) {
    this.#ctx = ctx;
    this.#records = records;
    ctx.on("agent/created", ({ agent }: { agent: Agent }) => {
      const prompt: SystemPrompt = agent.ctx.systemPrompt;
      // Required, or it is dropped with everything that isn't our own instructions. Read anew before each turn.
      prompt.context({
        name: "dsh-shell:members",
        order: 0,
        required: true,
        interpolate: false,
        text: () => told(this.#spaceOf(agent)?.memberBotIds ?? []),
      });
    });
    ctx.on("tools/pre-execute", async (call, next) => {
      const decision = await next();
      if (decision.kind !== "allow" || call.agent === undefined) return decision;
      const bot = await this.#setToWork(call.agent, call.name, call.arguments as Record<string, unknown>);
      if (bot === undefined) return decision;
      const reason = `The person has taken the ${botName(bot)} out of this Space. Go on without it.`;
      return { kind: "deny", reason };
    });
  }

  /** Whether a session that starts is only put into its Space. */
  isJoining(sessionId: string): boolean {
    return this.#joining.has(sessionId);
  }

  /** The same when it ends, which it does once. */
  hasJoined(sessionId: string): boolean {
    return this.#joining.delete(sessionId);
  }

  /** A Bot has begun to work in a session for the lead of this Space. */
  show(spaceId: string, sessionId: string, bot: BotId): void {
    const space = this.#records.space(spaceId);
    const agents = this.#records.agents(spaceId);
    if (space === undefined || agents[sessionId] !== undefined) return;
    const memberBotIds = [...new Set([...space.memberBotIds, bot])];
    this.#records.saveSpace({ ...space, memberBotIds }, { ...agents, [sessionId]: bot });
  }

  /** Puts a Bot into a Space. One that has been there takes up again what it knows of it. */
  async add({ id }: Space, lead: Agent, bot: BotId): Promise<void> {
    if (!Object.values(this.#records.agents(id)).includes(bot)) await this.#start(lead, bot);
    const space = this.#records.space(id);
    if (space === undefined || space.memberBotIds.includes(bot)) return;
    this.#records.saveSpace({ ...space, memberBotIds: [...space.memberBotIds, bot] });
  }

  /** Takes a Bot out of a Space and stops what it is at there. */
  remove(space: Space, bot: string): void {
    this.#records.saveSpace({ ...space, memberBotIds: space.memberBotIds.filter((id) => id !== bot) });
    const subagents: SubagentRuntime = this.#ctx.subagents;
    for (const [sessionId, one] of Object.entries(this.#records.agents(space.id))) {
      if (one === bot) subagents.interrupt(sessionId as SessionId, { kind: "user" });
    }
  }

  /**
   * Starts a Bot for the lead, as upstream lets only agents do, and stops it again before it has done anything: it is
   * there, by its name, and takes up work once the lead writes to it.
   */
  async #start(lead: Agent, bot: BotId): Promise<void> {
    const subagents: SubagentRuntime = this.#ctx.subagents;
    const childId = randomUUID() as SessionId;
    this.#joining.add(childId);
    const started = await subagents.startActivation({
      provider: "spawn",
      childId,
      name: bot,
      label: BOTS[bot].name,
      agentPreset: presetOf(bot),
      prompt: [
        { type: "text", text: "The person has put you into this Space. Your work comes with the next message." },
      ],
      parent: lead,
      signal: new AbortController().signal,
      // Or the lead would hear that it has come to an end.
      delivery: "caller",
    });
    await started.dispose();
  }

  /** The Space that an agent leads. */
  #spaceOf({ session }: Agent): Space | undefined {
    const presets: AgentPresetRegistry = this.#ctx.agentPresets;
    return this.#records.space(spaceOf(presets, session)?.id ?? "");
  }

  /** The Bot that a lead is about to give work with this tool, when the person has taken it out. */
  async #setToWork(agent: Agent, tool: string, input: Record<string, unknown>): Promise<string | undefined> {
    const space = this.#spaceOf(agent);
    if (space === undefined) return undefined;
    const agents = this.#records.agents(space.id);
    let bot: string | undefined;
    if (tool === "subagent") bot = botOn(String(input["agent_preset"]));
    if (tool === "send_message") {
      const subagents: SubagentRuntime = this.#ctx.subagents;
      const named = subagents.resolveName(agent, String(input["agent"]), new AbortController().signal);
      bot = agents[await named.catch(() => "")];
    }
    const wasTakenOut = bot !== undefined && Object.values(agents).includes(bot) && !space.memberBotIds.includes(bot);
    return wasTakenOut ? bot : undefined;
  }
}

function told(names: string[]): string {
  if (names.length === 0) return "";
  return `Members who are in this Space already, by \`name\`: ${names.join(", ")}. Give them work with \`send_message\`; they can't be started again.`;
}
