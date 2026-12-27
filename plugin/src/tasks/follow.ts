// Watches dsh for what the protocol calls a task, and keeps the records: the work that the SuperAgent hands to a Bot, and
// the work of each Space's lead.

import { join } from "node:path";

import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SubagentRunInfo } from "@deepseek-ai/dsh-subagent";
import type { PresentedFile } from "@deepseek-ai/dsh-tool-present/types";
import type { ApprovalRequestEvent } from "@deepseek-ai/dsh-user-approval/types";
import type { AskUserQuestionRequestEvent } from "@deepseek-ai/dsh-user-questions/types";

import { approval, questions } from "../decisions/index.ts";
import { FOLDER, keep } from "../deliverables/index.ts";
import type { Records } from "../records/index.ts";
import { botLedSpace, DEFAULT_SPACE, SPACE, SUPERAGENT_PRESET } from "../spaces/index.ts";
import { HANDED_WORK } from "./index.ts";
import { LeadWork } from "./lead-work.ts";

/** The services of dsh that `follow` uses. */
export const inject = ["agentPresets", "agents", "profileContext"];

export function follow(ctx: Context, records: Records): void {
  const { home }: ProfileContext = ctx.profileContext;
  const presets: AgentPresetRegistry = ctx.agentPresets;
  const leads = new WeakMap<Session, LeadWork>();
  // One after another, so that two versions of a file never get the same number.
  let copied = Promise.resolve();

  /** The Space whose lead runs this session: the default one, or one of its own. None for any other session. */
  function spaceOf(session: Session): string | undefined {
    if (session.header.origin === "subagent") return undefined;
    const preset = presets.presetForSession(session);
    if (preset === SUPERAGENT_PRESET) return DEFAULT_SPACE;
    return preset === SPACE.preset ? session.id : undefined;
  }

  function leadOf(session: Session): LeadWork | undefined {
    const spaceId = spaceOf(session);
    if (spaceId === undefined) return undefined;
    const known = leads.get(session);
    if (known !== undefined) return known;
    const bot = spaceId === DEFAULT_SPACE ? undefined : SPACE.lead;
    const lead = new LeadWork(records, spaceId, bot, () => ctx.agents.get(session.id)?.status !== "running");
    leads.set(session, lead);
    return lead;
  }

  /**
   * The lead that has just put a member to work, or whose member has just stopped. The SuperAgent's Bots have tasks of
   * their own.
   */
  function leadOfMember({ parentSessionId }: SubagentRunInfo): LeadWork | undefined {
    const session = ctx.agents.get(parentSessionId)?.session;
    return session === undefined || spaceOf(session) === DEFAULT_SPACE ? undefined : leadOf(session);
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
    const spaceId = spaceOf(session);
    if (spaceId === undefined || spaceId === DEFAULT_SPACE) return;
    if (title !== undefined || !records.hasSpace(spaceId)) records.saveSpace(botLedSpace(spaceId, title ?? ""));
  }

  ctx.on("session/event", (session, event) => {
    if (event.type === "turn/start") {
      showSpace(session);
    } else if (event.type === "session/title") {
      showSpace(session, event.data.title);
    } else if (event.type === "user/message") {
      const lead = leadOf(session);
      if (lead !== undefined && event.data.source.kind === "user") lead.asked = text(event.data);
    } else if (event.type === "deliverables/presented") {
      const lead = leadOf(session);
      if (lead !== undefined) handOver(lead, event.data.files);
    } else if (event.type === "turn/end") {
      const lead = leadOf(session);
      if (lead !== undefined) lead.lastTurn = event.data.reason;
    }
  });
  ctx.on(HANDED_WORK, (task) => records.saveTask(task));
  ctx.on("agent/status", ({ agent }: { agent: Agent }) => leads.get(agent.session)?.settle());
  ctx.on("subagent/start", (info: SubagentRunInfo) => void leadOfMember(info)?.begin());
  ctx.on("subagent/end", (info: SubagentRunInfo) => leadOfMember(info)?.finish());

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

function text({ content }: UserMessage): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
}
