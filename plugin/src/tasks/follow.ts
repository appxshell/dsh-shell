// Watches dsh for what the protocol calls a task, and keeps the records: the work that the SuperAgent hands to a Bot, and
// the work of each Space's lead.

import { join } from "node:path";

import { SpaceSchema } from "@appxshell/dsh-protocol/dsh";
import { equals } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import type { SubagentRunEndInfo, SubagentRunInfo } from "@deepseek-ai/dsh-subagent";
import type { PresentedFile } from "@deepseek-ai/dsh-tool-present/types";

import { askedIn } from "../decisions/parts.ts";
import { FOLDER, keep } from "../deliverables/index.ts";
import { SOURCE as FROM_A_SPACE, textFrom } from "../delivery/messages.ts";
import type { Records } from "../records/index.ts";
import { type BotId, botOn } from "../roster/bots.ts";
import { foldersOf, inject as KNOWS_FOLDERS } from "../spaces/folders.ts";
import { botLedSpace, DEFAULT_SPACE } from "../spaces/index.ts";
import { spaceOf } from "../spaces/sessions.ts";
import { handedOver, placeIn } from "../timeline/messages.ts";
import { HandedWork } from "./handed-work.ts";
import { textOf } from "./index.ts";
import { LeadWork } from "./lead-work.ts";

/** The services of dsh that `follow` uses. */
export const inject = ["agentPresets", "agents", "sessionProjections", ...KNOWS_FOLDERS];

/**
 * Returns what gives the work of the lead whose session it is, when it is a lead's. `joining` has the sessions of the
 * members that are only being put into their Space.
 */
export function follow(
  ctx: Context,
  records: Records,
  joining: Set<string>,
): (session: Session) => LeadWork | undefined {
  const { home }: ProfileContext = ctx.profileContext;
  const presets: AgentPresetRegistry = ctx.agentPresets;
  const projections: SessionProjectionRegistry = ctx.sessionProjections;
  const leads = new WeakMap<Session, LeadWork>();
  /** What the SuperAgent's Bots work on, by the sessions they do it in. */
  const handed = new Map<string, HandedWork>();
  // One after another, so that two versions of a file never get the same number.
  let copied = Promise.resolve();

  function leadOf(session: Session): LeadWork | undefined {
    const space = spaceOf(presets, session);
    if (space === undefined) return undefined;
    const known = leads.get(session);
    if (known !== undefined) return known;
    const isIdle = () => ctx.agents.get(session.id)?.status !== "running";
    // One that has waited for the person since before dsh, or the session, was last started.
    const waiting = [...records.tasks()].find((task) => askedIn(task) === session.id);
    const lead = new LeadWork(records, space, isIdle, waiting?.id);
    leads.set(session, lead);
    return lead;
  }

  /** A lead has just put a Bot to work. What the SuperAgent hands out is a task of its own, otherwise it is the lead's. */
  function begin({ id, parentSessionId }: SubagentRunInfo): void {
    const lead = ctx.agents.get(parentSessionId)?.session;
    if (lead === undefined) return;
    const session = ctx.agents.get(id)?.session;
    const bot = session && botOn(presets.presetForSession(session));
    const space = spaceOf(presets, lead);
    if (space?.id !== DEFAULT_SPACE) {
      if (space !== undefined && bot !== undefined) showMember(space.id, bot);
      if (!joining.has(id)) leadOf(lead)?.begin();
      return;
    }
    if (session === undefined || bot === undefined) return;
    const { subagent } = projections.getProjections(session, ["subagent"]).values;
    handed.set(id, new HandedWork(records, id, bot, subagent?.label ?? ""));
  }

  function finish(info: SubagentRunEndInfo): void {
    handed.get(info.id)?.finish(info);
    handed.delete(info.id);
    if (joining.delete(info.id)) return;
    const lead = ctx.agents.get(info.parentSessionId)?.session;
    if (lead !== undefined && spaceOf(presets, lead)?.id !== DEFAULT_SPACE) leadOf(lead)?.finish();
  }

  function handOver(session: Session, lead: LeadWork, files: readonly PresentedFile[], messageId: string): void {
    for (const file of files) {
      const before = copied;
      const made = lead.produce(async (task) => {
        await before;
        return keep(join(home, FOLDER), file, messageId, task, records.tasks());
      });
      copied = made.catch((error: unknown) => ctx.logger.error(`"${file.path}" can't be handed over`, error));
    }
    void copied.then(() => {
      const space = records.space(spaceOf(presets, session)?.id ?? "");
      const message = space && handedOver(space, messageId, records.tasks());
      if (message !== undefined) records.tell(message);
    });
  }

  /** The first turn makes a session a Space: until then it could still become something else. */
  function showSpace(session: Session, title?: string): void {
    const { id = "", lead } = spaceOf(presets, session) ?? {};
    if (lead === undefined) return;
    const before = records.space(id);
    const folders = foldersOf(ctx, session);
    const now = { ...(before ?? botLedSpace(id, lead, "", folders)), folders };
    if (title !== undefined) now.title = title;
    if (before === undefined || !equals(SpaceSchema, before, now)) records.saveSpace(now);
  }

  function showMember(spaceId: string, bot: BotId): void {
    const space = records.space(spaceId);
    if (space === undefined || space.memberBotIds.includes(bot)) return;
    records.saveSpace({ ...space, memberBotIds: [...space.memberBotIds, bot] });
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
      if (lead !== undefined) handOver(session, lead, event.data.files, placeIn(session.id, event.seq));
    } else if (event.type === "turn/end") {
      const work = handed.get(session.id) ?? leadOf(session);
      if (work !== undefined) work.lastTurn = event.data.reason;
    }
  });
  ctx.on("agent/status", ({ agent }: { agent: Agent }) => leads.get(agent.session)?.settle());
  ctx.on("subagent/start", begin);
  ctx.on("subagent/end", finish);
  return leadOf;
}

/** What the person, a lead or another Space says in a message. Nothing when it is one of dsh's own. */
function text(message: UserMessage): string | undefined {
  const { content, source } = message;
  if (source.kind === FROM_A_SPACE) return textOf(textFrom(message));
  // Upstream says before a lead's words whose they are, and after them how a result gets back.
  const words = source.kind === "agent-message" ? content.slice(1, 2) : content;
  if (source.kind !== "user" && source.kind !== "agent-message") return undefined;
  return textOf(words);
}
