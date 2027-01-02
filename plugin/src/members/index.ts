// The Bots that work for a Space's lead: how one comes into the Space, and what the person says to it there themselves. To
// upstream each is a subagent of the lead, and a person can write to one of those as to any agent.

import { randomUUID } from "node:crypto";

import { type Message, Role } from "@appxshell/dsh-protocol/a2a";
import type { Space } from "@appxshell/dsh-protocol/dsh";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { AssistantMessage } from "@deepseek-ai/dsh-llm";
import type { Session, SessionEvent, SessionId } from "@deepseek-ai/dsh-session";
import type { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import type { SubagentPromptRequestId, SubagentRuntime } from "@deepseek-ai/dsh-subagent";

import { backFrom } from "../decisions/answered.ts";
import { type BotId, botOn, BOTS, presetOf } from "../roster/bots.ts";
import { spaceOf } from "../spaces/sessions.ts";
import { textOf } from "../tasks/index.ts";
import type { LeadWork } from "../tasks/lead-work.ts";
import { PERSON, spoken, theBot } from "../timeline/messages.ts";
import { aside, before } from "./briefing.ts";
import { keepSaid, saidIn } from "./said.ts";

/** The services of dsh that `Members` uses. */
export const inject = ["agentPresets", "agents", "sessionController", "sessionProjections", "subagents"];

interface Parts {
  /** The sessions of the members that are only being put into their Space, which is no work yet. */
  joining: Set<string>;
  /** The work of the lead whose session it is. */
  workOf: (session: Session) => LeadWork | undefined;
  /** What was said last in a Space. */
  saidIn: (space: Space) => Promise<Message[]>;
}

export class Members {
  readonly #ctx: Context;
  readonly #parts: Parts;
  /** What was said to members since dsh started, by its ids. */
  readonly #said = new Set<string>();
  /** Those who have heard something and not answered yet, by their sessions, with the last thing that each has said. */
  readonly #answering = new Map<SessionId, AssistantMessage | undefined>();
  /** What is being said, one after another: the same message sent again meanwhile is the same one. */
  #last: Promise<void> = Promise.resolve();

  constructor(ctx: Context, parts: Parts) {
    this.#ctx = ctx;
    this.#parts = parts;
    ctx.on("session/event", (session, event) => this.#hear(session, event));
  }

  /**
   * Starts a member for the lead, as upstream lets only agents do, and stops it again before it has done anything: it
   * is there, by its name, and takes up work once somebody writes to it. Returns its session.
   */
  async join(lead: Agent, bot: BotId): Promise<SessionId> {
    const subagents: SubagentRuntime = this.#ctx.subagents;
    const childId = randomUUID() as SessionId;
    this.#parts.joining.add(childId);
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
    return childId;
  }

  /**
   * Says something to these Bots for the person. One that isn't in the Space comes in, and one at work hears it at its
   * next step. The lead is told of it, and hears like of any other work when it is done.
   */
  say(space: Space, id: string, text: string, bots: BotId[]): Promise<void> {
    const said = this.#last.then(() => this.#say(space, id, text, bots));
    this.#last = said.catch(() => undefined);
    return said;
  }

  async #say(space: Space, id: string, text: string, bots: BotId[]): Promise<void> {
    const subagents: SubagentRuntime = this.#ctx.subagents;
    const sessions: SessionController = this.#ctx.sessionController;
    const found = await sessions.resolveAgent(space.id as SessionId);
    if ("error" in found) throw new Error("The Space can't be reached", { cause: found.error });
    const lead = found.agent;
    if (await wasSaid(lead.session, id)) return;

    const work = this.#parts.workOf(lead.session);
    if (work !== undefined) work.asked = text;
    const earlier = await this.#parts.saidIn(space);
    const sessionIds: SessionId[] = [];
    for (const bot of bots) {
      // eslint-disable-next-line no-await-in-loop -- in the order that the person named them
      sessionIds.push(this.#sessionOf(lead.session, bot) ?? (await this.join(lead, bot)));
    }
    this.#said.add(id);
    const requestId = id as SubagentPromptRequestId;
    await Promise.all(
      bots.map((bot, at) => {
        const content = [before(earlier, bot), text].flatMap((part) =>
          part === undefined ? [] : [{ type: "text" as const, text: part }],
        );
        const childSessionId = sessionIds[at] as SessionId;
        const request = { requestId, childSessionId, delivery: "steer", content } as const;
        return subagents.prompt(request, new AbortController().signal);
      }),
    );
    keepSaid(lead.session, spoken({ messageId: id, contextId: space.id, role: Role.USER }, text, PERSON));
    lead.inject(aside(bots, text));
  }

  #sessionOf(lead: Session, bot: BotId): SessionId | undefined {
    const projections: SessionProjectionRegistry = this.#ctx.sessionProjections;
    const { subagentCatalog = [] } = projections.getProjections(lead, ["subagentCatalog"]).values;
    return subagentCatalog.find((entry) => entry.mode === "continuable" && entry.name === bot)?.id;
  }

  /** Waits for what a member answers, which is the last thing that it says before it stops. */
  #hear(session: Session, event: SessionEvent): void {
    const { id } = session;
    if (event.type === "user/message") {
      const { source } = event.data;
      if (source.kind === "user" && "rpcId" in source && this.#said.has(source.rpcId))
        this.#answering.set(id, undefined);
    } else if (!this.#answering.has(id)) {
      // Nobody waits for it.
    } else if (event.type === "assistant/message") {
      if (textOf(event.data.message.content).trim() !== "") this.#answering.set(id, event.data.message);
    } else if (event.type === "turn/end") {
      const answer = this.#answering.get(id);
      this.#answering.delete(id);
      // The lead hears why, and tells the person.
      if (answer !== undefined && event.data.reason.kind === "completed") this.#answer(session, answer);
    }
  }

  #answer(member: Session, { id: messageId, content }: AssistantMessage): void {
    const presets: AgentPresetRegistry = this.#ctx.agentPresets;
    const { parentSession } = member.header;
    const lead = parentSession && this.#ctx.agents.get(parentSession)?.session;
    const space = lead && spaceOf(presets, lead);
    const bot = botOn(presets.presetForSession(member));
    if (!lead || space === undefined || bot === undefined) return;
    keepSaid(lead, spoken({ messageId, contextId: space.id, role: Role.AGENT }, textOf(content), theBot(bot)));
  }
}

async function wasSaid(lead: Session, id: string): Promise<boolean> {
  for await (const event of backFrom(lead, lead.seq)) if (saidIn(event)?.messageId === id) return true;
  return false;
}
