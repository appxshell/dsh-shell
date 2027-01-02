// What dsh's log of a session has of what was said and handed over in a Space, as A2A's messages. The rest of it isn't for
// the person: reasoning, tools, and what dsh, a member or we tell the lead.

import { type Message, MessageSchema, type Part, Role, type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import {
  BetweenSpacesSchema,
  BotDraftSchema,
  HandoffSchema,
  Participant_Kind,
  ParticipantSchema,
  ScheduledSchema,
  type Space,
} from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { timestampFromMs, TimestampSchema } from "@bufbuild/protobuf/wkt";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

import { versions } from "../deliverables/index.ts";
import { SOURCE as FROM_A_SPACE, textFrom } from "../delivery/messages.ts";
import { sentIn } from "../delivery/sent.ts";
import { botCalled, type BotId, botName, botOn } from "../roster/bots.ts";
import { draftedIn } from "../roster/drafted.ts";
import { dueIn } from "../schedules/due.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { END_STATES, textOf, textPart } from "../tasks/index.ts";

/** Where a message's metadata holds its `Participant`. */
const PARTICIPANT = "dsh.participant";
/** And its `BetweenSpaces`. */
const BETWEEN = "dsh.between";
/** And its `Handoff`. */
const HANDOFF = "dsh.handoff";
/** And its `Scheduled`. */
const SCHEDULED = "dsh.scheduled";
/** And its `BotDraft`. */
const BOT_DRAFT = "dsh.bot_draft";
/** And when it was said, as a timestamp in proto JSON. */
const TIME = "dsh.time";

/** What the person is told of this event, when the person, the lead or another Space said something with it. */
export function said(space: Space, event: SessionEvent): Message | undefined {
  // What the SuperAgent hears from a Space it tells the person itself.
  const unheard =
    space.id === DEFAULT_SPACE && event.type === "user/message" && event.data.source.kind === FROM_A_SPACE;
  return unheard ? undefined : inWordsOf(space, event);
}

/** The same with what the SuperAgent hears from another Space. */
export function inWordsOf(space: Pick<Space, "id" | "leadBotId">, event: SessionEvent): Message | undefined {
  // Upstream's compaction writes messages anew, in place of those that were said.
  if (!("surfaceOp" in event) || event.surfaceOp !== "append") return undefined;
  const { time } = event;
  if (event.type === "user/message") {
    const { id, source, content } = event.data;
    if (source.kind === FROM_A_SPACE) {
      const between = { fromSpaceId: source.from, toSpaceId: space.id };
      const init = { messageId: id, contextId: space.id, role: Role.AGENT, time };
      return inWords(init, textFrom(event.data), leadOf({ leadBotId: source.bot }), { between });
    }
    const due = dueIn(event.data);
    if (due !== undefined) {
      const init = { messageId: id, contextId: space.id, role: Role.USER, time };
      return message(init, [textPart(due.text)], HUMAN, { scheduled: { scheduleIds: due.ids } });
    }
    if (source.kind !== "user") return undefined;
    // Whoever sent it to dsh gave it an id of their own, and knows it by that.
    const messageId = "rpcId" in source ? source.rpcId : id;
    return inWords({ messageId, contextId: space.id, role: Role.USER, time }, content, HUMAN);
  }
  if (event.type === "assistant/message") {
    const { id: messageId, content } = event.data.message;
    return inWords({ messageId, contextId: space.id, role: Role.AGENT, time }, content, leadOf(space));
  }
  if (event.type === "tool/result") {
    const drafted = draftedIn(event.data.meta);
    if (drafted !== undefined) {
      const init = { messageId: placeIn(space.id, event.seq), contextId: space.id, role: Role.AGENT, time };
      return message(init, [textPart(drafted.name)], leadOf(space), { botDraft: drafted });
    }
    const sent = sentIn(event.data.meta);
    if (sent === undefined) return undefined;
    const between = { fromSpaceId: space.id, toSpaceId: sent.to };
    const init = { messageId: sent.id, contextId: space.id, role: Role.AGENT, time };
    return inWords(init, [{ type: "text", text: sent.text }], leadOf(space), { between });
  }
  return undefined;
}

/** The id of a message that dsh has none for: where what it tells is in the log of its session. */
export const placeIn = (sessionId: string, seq: number): string => `${sessionId}/${seq}`;

/** The message that has the files in it that were handed over with it, when any of them could be kept. */
export function handedOver(space: Space, messageId: string, time: number, tasks: Iterable<Task>): Message | undefined {
  const parts = versions(tasks).flatMap(([artifact, details]) =>
    details.messageId === messageId ? artifact.parts : [],
  );
  if (parts.length === 0) return undefined;
  return message({ messageId, contextId: space.id, role: Role.AGENT, time }, parts, leadOf(space));
}

/** What was asked and answered, as `answeredIn` gives it. It is the person who settled it. */
export function settled({ id: contextId }: Space, messageId: string, time: number, parts: Part[]): Message {
  return message({ messageId, contextId, role: Role.USER, time }, parts, HUMAN);
}

/** The id of the message that stands for a task which began at this place of a log. */
export const cardAt = (place: string, taskId: string): string => `${place}/${taskId}`;

/** The message that stands for a task on the timeline. What there is to show of it is in the task. */
export function cardOf({ id: taskId, contextId }: Task, messageId: string): Message {
  return create(MessageSchema, { messageId, contextId, taskId, role: Role.AGENT });
}

/** Whose work it is, in a Space or on a task. */
type Doer = Pick<Space, "id" | "leadBotId">;

/** What a lead tells a Bot that does a task for it. */
export function handedOut(
  lead: Doer,
  { id: messageId, time }: { id: string; time: number },
  to: BotId,
  words: string,
): Message {
  const init = { messageId, contextId: lead.id, role: Role.USER, time };
  return message(init, [textPart(words)], leadOf(lead), { handoff: { to: botAs(to) } });
}

/**
 * What passes between a lead and its members with this event of the lead's log. `call` is what the tool was called
 * with, when it is a tool's result.
 */
export function handoffIn(
  space: Space,
  event: SessionEvent,
  call: { name: string; arguments: string } | undefined,
): Message | undefined {
  const messageId = `${placeIn(space.id, event.seq)}/handoff`;
  const init = { messageId, contextId: space.id, role: Role.AGENT, time: event.time };
  const back = handedBack(event);
  if (back !== undefined) {
    const { bot, outcome, words } = back;
    return message(init, [textPart(words)], botAs(bot), { handoff: { to: leadOf(space), outcome } });
  }
  if (event.type !== "tool/result" || event.data.message.isError === true) return undefined;
  if (call?.name !== "subagent" && call?.name !== "send_message") return undefined;
  const { agent_preset: preset = "", name = "", agent = name, description: title = "", ...rest } = textsIn(call);
  const bot = botOn(preset) ?? botCalled(agent);
  if (bot === undefined) return undefined;
  const words = textPart(rest["prompt"] ?? rest["message"] ?? "");
  return message(init, [words], leadOf(space), { handoff: { to: botAs(bot), title } });
}

/** Which Bot has stopped working for the lead whose log this is from, and how that ended. */
export function handedBack(event: SessionEvent): { bot: BotId; outcome: TaskState; words: string } | undefined {
  if (event.type !== "user/message" || event.data.source.kind !== "subagent-settled") return undefined;
  const { summary, stopReason = "completed" } = event.data.source;
  // Upstream names it there and nowhere else in the message.
  const bot = botCalled(/^Background subagent (\S+)/.exec(summary)?.[1] ?? "");
  if (bot === undefined) return undefined;
  const outcome = END_STATES[stopReason] ?? TaskState.FAILED;
  // First comes a line about the end, then one that says that the Bot's words follow.
  return { bot, outcome, words: outcome === TaskState.COMPLETED ? textOf(event.data.content.slice(2)) : "" };
}

/** What a tool was called with. Nothing when the model got it wrong, and then the tool refuses. */
export function argumentsOf(call: { arguments: string }): Record<string, unknown> {
  try {
    return JSON.parse(call.arguments) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function textsIn(call: { arguments: string }): Partial<Record<string, string>> {
  const given = Object.entries(argumentsOf(call));
  return Object.fromEntries(given.filter((one): one is [string, string] => typeof one[1] === "string"));
}

type Who = MessageInitShape<typeof ParticipantSchema>;
interface Added {
  between?: MessageInitShape<typeof BetweenSpacesSchema>;
  handoff?: MessageInitShape<typeof HandoffSchema>;
  scheduled?: MessageInitShape<typeof ScheduledSchema>;
  botDraft?: MessageInitShape<typeof BotDraftSchema>;
}
type Init = MessageInitShape<typeof MessageSchema> & { time: number };

const HUMAN: Who = { kind: Participant_Kind.HUMAN };

const botAs = (id: BotId): Who => ({ kind: Participant_Kind.BOT, botId: id, displayName: botName(id) });

function leadOf({ leadBotId }: Pick<Space, "leadBotId">): Who {
  if (leadBotId === "") return { kind: Participant_Kind.SUPERAGENT };
  return { kind: Participant_Kind.BOT, botId: leadBotId, displayName: botName(leadBotId) };
}

function inWords(init: Init, content: readonly ContentBlock[], who: Who, added?: Added): Message | undefined {
  const text = textOf(content);
  // A lead that only uses a tool says nothing.
  return text.trim() === "" ? undefined : message(init, [textPart(text)], who, added);
}

function message(
  { time, ...init }: Init,
  parts: Part[],
  who: Who,
  { between, handoff, scheduled, botDraft }: Added = {},
): Message {
  const metadata = {
    [PARTICIPANT]: toJson(ParticipantSchema, create(ParticipantSchema, who)),
    [TIME]: toJson(TimestampSchema, timestampFromMs(time)),
    ...(between && { [BETWEEN]: toJson(BetweenSpacesSchema, create(BetweenSpacesSchema, between)) }),
    ...(handoff && { [HANDOFF]: toJson(HandoffSchema, create(HandoffSchema, handoff)) }),
    ...(scheduled && { [SCHEDULED]: toJson(ScheduledSchema, create(ScheduledSchema, scheduled)) }),
    ...(botDraft && { [BOT_DRAFT]: toJson(BotDraftSchema, create(BotDraftSchema, botDraft)) }),
  };
  return create(MessageSchema, { ...init, parts, metadata });
}
