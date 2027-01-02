// Watches dsh for what the protocol calls a task, and keeps the records: the work that the SuperAgent hands to a Bot, and
// the work of each Space's lead.

import { join } from "node:path";

import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import type { SubagentRunEndInfo, SubagentRunInfo } from "@deepseek-ai/dsh-subagent";
import type { PresentedFile } from "@deepseek-ai/dsh-tool-present/types";
import type { ApprovalRequestEvent } from "@deepseek-ai/dsh-user-approval/types";
import type { AskUserQuestionRequestEvent } from "@deepseek-ai/dsh-user-questions/types";

import { approval, questions } from "../decisions/index.ts";
import { FOLDER, keep } from "../deliverables/index.ts";
import type { Records } from "../records/index.ts";
import { type BotId, botOn } from "../roster/bots.ts";
import { botLedSpace, DEFAULT_SPACE, SUPERAGENT_PRESET } from "../spaces/index.ts";
import { HandedWork } from "./handed-work.ts";
import { LeadWork } from "./lead-work.ts";

/** The services of dsh that `follow` uses. */
export const inject = ["agentPresets", "agents", "profileContext", "sessionProjections"];

export function follow(ctx: Context, records: Records): void {
  const { home }: ProfileContext = ctx.profileContext;
  const presets: AgentPresetRegistry = ctx.agentPresets;
  const projections: SessionProjectionRegistry = ctx.sessionProjections;
  const leads = new WeakMap<Session, LeadWork>();
  /** What the SuperAgent's Bots work on, by the sessions they do it in. */
  const handed = new Map<string, HandedWork>();
  // One after another, so that two versions of a file never get the same number.
  let copied = Promise.resolve();

  /** The Space whose lead runs this session, and the lead when it is a Bot. None for any other session. */
  function spaceOf(session: Session): { id: string; lead?: BotId } | undefined {
    if (session.header.origin === "subagent") return undefined;
    const preset = presets.presetForSession(session);
    if (preset === SUPERAGENT_PRESET) return { id: DEFAULT_SPACE };
    const lead = botOn(preset);
    return lead === undefined ? undefined : { id: session.id, lead };
  }

  function leadOf(session: Session): LeadWork | undefined {
    const space = spaceOf(session);
    if (space === undefined) return undefined;
    const known = leads.get(session);
    if (known !== undefined) return known;
    const lead = new LeadWork(records, space.id, space.lead, () => ctx.agents.get(session.id)?.status !== "running");
    leads.set(session, lead);
    return lead;
  }

  /** A lead has just put a Bot to work. What the SuperAgent hands out is a task of its own, otherwise it is the lead's. */
  function begin({ id, parentSessionId }: SubagentRunInfo): void {
    const lead = ctx.agents.get(parentSessionId)?.session;
    if (lead === undefined) return;
    if (spaceOf(lead)?.id !== DEFAULT_SPACE) {
      leadOf(lead)?.begin();
      return;
    }
    const session = ctx.agents.get(id)?.session;
    if (session === undefined) return;
    const bot = botOn(presets.presetForSession(session));
    if (bot === undefined) return;
    const { subagent } = projections.getProjections(session, ["subagent"]).values;
    handed.set(id, new HandedWork(records, id, bot, subagent?.label ?? ""));
  }

  function finish(info: SubagentRunEndInfo): void {
    handed.get(info.id)?.finish(info);
    handed.delete(info.id);
    const lead = ctx.agents.get(info.parentSessionId)?.session;
    if (lead !== undefined && spaceOf(lead)?.id !== DEFAULT_SPACE) leadOf(lead)?.finish();
  }

  function handOver(lead: LeadWork, files: readonly PresentedFile[]): void {
    for (const file of files) {
      const before = copied;
      const made = lead.produce(async (task) => {
        await before;
        return keep(join(home, FOLDER), file, task, records.tasks());
      });
      copied = made.catch((error: unknown) => ctx.logger.error(`"${file.path}" can't be handed over`, error));
    }
  }

  /** The first turn makes a session a Space: until then it could still become something else. */
  function showSpace(session: Session, title?: string): void {
    const { id = "", lead } = spaceOf(session) ?? {};
    if (lead === undefined) return;
    if (title !== undefined || !records.hasSpace(id)) records.saveSpace(botLedSpace(id, lead, title ?? ""));
  }

  ctx.on("session/event", (session, event) => {
    if (event.type === "turn/start") {
      showSpace(session);
    } else if (event.type === "session/title") {
      showSpace(session, event.data.title);
    } else if (event.type === "user/message") {
      const asked = text(event.data);
      if (asked === undefined) return;
      handed.get(session.id)?.hear(asked);
      const lead = leadOf(session);
      if (lead !== undefined) lead.asked = asked;
    } else if (event.type === "deliverables/presented") {
      const lead = leadOf(session);
      if (lead !== undefined) handOver(lead, event.data.files);
    } else if (event.type === "turn/end") {
      const work = handed.get(session.id) ?? leadOf(session);
      if (work !== undefined) work.lastTurn = event.data.reason;
    }
  });
  ctx.on("agent/status", ({ agent }: { agent: Agent }) => leads.get(agent.session)?.settle());
  ctx.on("subagent/start", begin);
  ctx.on("subagent/end", finish);

  /** Shows that the person has something to decide for as long as dsh waits for the answer, whoever gives it. */
  async function whileAsked<Answer>(
    agent: Agent | undefined,
    parts: Parameters<LeadWork["ask"]>[0],
    answer: () => Promise<Answer>,
  ) {
    const done = agent === undefined ? undefined : leadOf(agent.session)?.ask(parts);
    try {
      return await answer();
    } finally {
      done?.();
    }
  }
  // First in line: whoever answers doesn't pass the question on.
  const first = { prepend: true };
  ctx.on(
    "user-questions/request",
    (request: AskUserQuestionRequestEvent, next) => whileAsked(request.agent, questions(request.questions), next),
    first,
  );
  ctx.on(
    "approval/request",
    (request: ApprovalRequestEvent, next) => whileAsked(request.agent, [approval(request)], next),
    first,
  );
}

/** What the person or a lead says in a message. Nothing when it is one of dsh's own. */
function text({ content, source }: UserMessage): string | undefined {
  // Upstream says before a lead's words whose they are, and after them how a result gets back.
  const words = source.kind === "agent-message" ? content.slice(1, 2) : content;
  if (source.kind !== "user" && source.kind !== "agent-message") return undefined;
  return words.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
}
