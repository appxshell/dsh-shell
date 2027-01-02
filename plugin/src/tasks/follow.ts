// Watches dsh for what the protocol calls a task, and keeps the records: the work that the SuperAgent hands to a Bot, and
// the work of each Space's lead.

import { join } from "node:path";

import { SpaceSchema } from "@appxshell/dsh-protocol/dsh";
import { equals } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { Session, SessionEvent, SessionId } from "@deepseek-ai/dsh-session";
import type { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import type { SubagentRunEndInfo, SubagentRunInfo } from "@deepseek-ai/dsh-subagent";
import type { PresentedFile } from "@deepseek-ai/dsh-tool-present/types";
import type { WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { askedIn } from "../decisions/parts.ts";
import { FOLDER, keep } from "../deliverables/index.ts";
import type { Records } from "../records/index.ts";
import { botOn } from "../roster/bots.ts";
import { dueIn } from "../schedules/due.ts";
import type { Schedules } from "../schedules/index.ts";
import { foldersOf, inject as KNOWS_FOLDERS } from "../spaces/folders.ts";
import { botLedSpace, DEFAULT_SPACE } from "../spaces/index.ts";
import type { Members } from "../spaces/members.ts";
import { spaceOf } from "../spaces/sessions.ts";
import { handedOut, handedOver, inWordsOf, placeIn } from "../timeline/messages.ts";
import { HandedWork } from "./handed-work.ts";
import { hasEnded, stop, textOf } from "./index.ts";
import { LeadWork } from "./lead-work.ts";

/** The services of dsh that `follow` uses. */
export const inject = ["agentPresets", "agents", "sessionProjections", ...KNOWS_FOLDERS];

/** Who is at work, by the sessions they work in. */
export interface AtWork {
  /** The work of the lead whose session it is, when it is a lead's. */
  leadOf: (session: Session) => LeadWork | undefined;
  /** What the SuperAgent handed to the Bot whose session it is, while the Bot works on it. */
  handedTo: (session: string) => HandedWork | undefined;
  /** The sessions of those that this lead has at work now. */
  membersOf: (session: string) => ReadonlySet<string>;
}

interface Parts {
  records: Records;
  schedules: Schedules;
  members: Members;
}

export function follow(ctx: Context, { records, schedules, members }: Parts): AtWork {
  const { home }: ProfileContext = ctx.profileContext;
  const presets: AgentPresetRegistry = ctx.agentPresets;
  const projections: SessionProjectionRegistry = ctx.sessionProjections;
  const leads = new WeakMap<Session, LeadWork>();
  /** What the SuperAgent's Bots work on, by the sessions they do it in. */
  const handed = new Map<string, HandedWork>();
  /** The members at work, by the sessions of their leads. */
  const working = new Map<string, Set<string>>();
  // One after another, so that two versions of a file never get the same number.
  let copied = Promise.resolve();

  const membersOf = (session: string): ReadonlySet<string> => working.get(session) ?? new Set();

  function leadOf(session: Session): LeadWork | undefined {
    const space = spaceOf(presets, session);
    if (space === undefined) return undefined;
    const known = leads.get(session);
    if (known !== undefined) return known;
    const isIdle = () => ctx.agents.get(session.id)?.status !== "running";
    const place = () => placeOf(session);
    // One that has waited for the person since before dsh, or the session, was last started.
    const waiting = [...records.tasks()].find((task) => askedIn(task) === session.id);
    const lead = new LeadWork(records, { id: space.id, bot: space.lead, isIdle, place }, waiting?.id);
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
      if (space !== undefined && bot !== undefined) members.show(space.id, id, bot);
      if (members.isJoining(id)) return;
      working.set(lead.id, new Set([...membersOf(lead.id), id]));
      leadOf(lead)?.begin();
      return;
    }
    if (session === undefined || bot === undefined) return;
    const { subagent } = projections.getProjections(session, ["subagent"]).values;
    handed.set(id, new HandedWork(records, { session: id, bot, title: subagent?.label ?? "", place: placeOf(lead) }));
  }

  function finish(info: SubagentRunEndInfo): void {
    handed.get(info.id)?.finish(info);
    handed.delete(info.id);
    if (members.hasJoined(info.id)) return;
    working.get(info.parentSessionId)?.delete(info.id);
    const lead = ctx.agents.get(info.parentSessionId)?.session;
    if (lead !== undefined && spaceOf(presets, lead)?.id !== DEFAULT_SPACE) leadOf(lead)?.finish();
  }

  function handOver(
    session: Session,
    lead: LeadWork,
    files: readonly PresentedFile[],
    seq: number,
    time: number,
  ): void {
    const messageId = placeIn(session.id, seq);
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
      const message = space && handedOver(space, messageId, time, records.tasks());
      if (message === undefined) return;
      records.tell(message);
      lead.note(message);
    });
  }

  /** The first turn makes a session a Space: until then it could still become something else. */
  function showSpace(session: Session, title?: string): void {
    const { id = "", lead } = spaceOf(presets, session) ?? {};
    if (lead === undefined) return;
    const before = records.space(id);
    const folders = foldersOf(ctx, id);
    const now = { ...(before ?? botLedSpace(id, lead, "", folders)), folders };
    if (title !== undefined) now.title = title;
    if (before === undefined || !equals(SpaceSchema, before, now)) records.saveSpace(now);
  }

  /** The person has put a Space away or taken it out again, here or in dsh's own interface. */
  function showArchived(id: string, archived: boolean): void {
    const space = records.space(id);
    if (space === undefined || space.archived === archived) return;
    records.saveSpace({ ...space, archived });
    if (!archived) return;
    for (const task of records.tasks()) {
      if (task.contextId === id && !hasEnded(task)) records.saveTask(stop(task, "aborted", "Its Space was put away"));
    }
  }

  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  for (const { id } of records.spaces()) showArchived(id, workspaces.archivedSessionIds.includes(id as SessionId));
  ctx.on("workspace/session-archived", ({ sessionId }) => showArchived(sessionId, true));
  ctx.on("workspace/session-unarchiving", ({ sessionId }) => showArchived(sessionId, false));

  ctx.on("session/event", (session, event) => {
    if (event.type === "turn/start") {
      showSpace(session);
    } else if (event.type === "session/title") {
      showSpace(session, event.data.title);
    } else if (event.type === "deliverables/presented") {
      const lead = leadOf(session);
      if (lead !== undefined) handOver(session, lead, event.data.files, event.seq, event.time);
    } else if (event.type === "turn/end") {
      const work = handed.get(session.id);
      if (work === undefined) leadOf(session)?.turnEnded(event.data.reason);
      else work.lastTurn = event.data.reason;
    } else if (event.type === "user/message" || event.type === "assistant/message") {
      const work = handed.get(session.id);
      if (work === undefined) hearLead(session, event);
      else hearBot(work, event);
    }
  });

  function hearLead(session: Session, event: Said): void {
    const { id, lead: leadBotId = "" } = spaceOf(presets, session) ?? {};
    const message = id === undefined ? undefined : inWordsOf({ id, leadBotId }, event);
    if (message === undefined) return;
    if (event.type === "user/message") leadOf(session)?.hear(message, schedules.titleOf(dueIn(event.data)?.ids ?? []));
    else leadOf(session)?.say(message, event.data.message.content);
  }

  function hearBot(work: HandedWork, event: Said): void {
    const message = inWordsOf({ id: DEFAULT_SPACE, leadBotId: work.bot }, event);
    if (event.type === "assistant/message") {
      if (message !== undefined) work.say(message, event.data.message.content);
    } else if (message !== undefined) {
      work.hear(message, true);
    } else if (event.data.source.kind === "agent-message") {
      // Upstream says before a lead's words whose they are, and after them how a result gets back.
      const words = textOf(event.data.content.slice(1, 2));
      const at = { id: event.data.id, time: event.time };
      work.hear(handedOut({ id: DEFAULT_SPACE, leadBotId: "" }, at, work.bot, words), false);
    }
  }

  ctx.on("agent/status", ({ agent }: { agent: Agent }) => leads.get(agent.session)?.settle());
  ctx.on("subagent/start", begin);
  ctx.on("subagent/end", finish);
  return { leadOf, handedTo: (session) => handed.get(session), membersOf };
}

type Said = SessionEvent<"user/message" | "assistant/message">;

/** Where a session's log is now: at what came last. */
const placeOf = ({ id, seq }: Session) => placeIn(id, seq - 1);
