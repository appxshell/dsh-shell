// What dsh's log of a session has of what was said and handed over in a Space, as A2A's messages. The rest of it isn't for
// the person: reasoning, tools, and what dsh, a member or we tell the lead.

import { type Message, MessageSchema, type Part, Role, type Task } from "@appxshell/dsh-protocol/a2a";
import { BetweenSpacesSchema, Participant_Kind, ParticipantSchema, type Space } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

import { versions } from "../deliverables/index.ts";
import { SOURCE as FROM_A_SPACE, textFrom } from "../delivery/messages.ts";
import { sentIn } from "../delivery/sent.ts";
import { saidIn } from "../members/said.ts";
import { botName } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { textOf, textPart } from "../tasks/index.ts";

/** Where a message's metadata holds its `Participant`. */
const PARTICIPANT = "dsh.participant";
/** And its `BetweenSpaces`. */
const BETWEEN = "dsh.between";

/** What a lead says when there is nothing to say, as it has to end its turn with something. */
const NOTHING = "-";

/** Whether this is no message, or can't be told from none yet. */
export const isNothing = (text: string): boolean => text.trim() === "" || text.trim() === NOTHING;

/** What the person, the lead, a member or another Space said with this event, if that is what it is. */
export function said(space: Space, event: SessionEvent): Message | undefined {
  const aside = saidIn(event);
  if (aside !== undefined) return aside;
  // Upstream's compaction writes messages anew, in place of those that were said.
  if (!("surfaceOp" in event) || event.surfaceOp !== "append") return undefined;
  if (event.type === "user/message") {
    const { id, source, content } = event.data;
    if (source.kind === FROM_A_SPACE) {
      // What the SuperAgent hears from a Space it tells the person itself.
      if (space.id === DEFAULT_SPACE) return undefined;
      const between = { fromSpaceId: source.from, toSpaceId: space.id };
      const init = { messageId: id, contextId: space.id, role: Role.AGENT };
      return inWords(init, textOf(textFrom(event.data)), leadOf({ leadBotId: source.bot }), between);
    }
    if (source.kind !== "user") return undefined;
    // Whoever sent it to dsh gave it an id of their own, and knows it by that.
    const messageId = "rpcId" in source ? source.rpcId : id;
    return inWords({ messageId, contextId: space.id, role: Role.USER }, textOf(content), PERSON);
  }
  if (event.type === "assistant/message") {
    const { id: messageId, content } = event.data.message;
    return inWords({ messageId, contextId: space.id, role: Role.AGENT }, textOf(content), leadOf(space));
  }
  if (event.type === "tool/result") {
    const sent = sentIn(event.data.meta);
    if (sent === undefined) return undefined;
    const between = { fromSpaceId: space.id, toSpaceId: sent.to };
    const init = { messageId: sent.id, contextId: space.id, role: Role.AGENT };
    return inWords(init, sent.text, leadOf(space), between);
  }
  return undefined;
}

/** The id of a message that dsh has none for: where what it tells is in the log of its session. */
export const placeIn = (sessionId: string, seq: number): string => `${sessionId}/${seq}`;

/** The message that has the files in it that were handed over with it, when any of them could be kept. */
export function handedOver(space: Space, messageId: string, tasks: Iterable<Task>): Message | undefined {
  const parts = versions(tasks).flatMap(([artifact, details]) =>
    details.messageId === messageId ? artifact.parts : [],
  );
  if (parts.length === 0) return undefined;
  return message({ messageId, contextId: space.id, role: Role.AGENT }, parts, leadOf(space));
}

/** What was asked and answered, as `answeredIn` gives it. It is the person who settled it. */
export function settled({ id: contextId }: Space, messageId: string, parts: Part[]): Message {
  return message({ messageId, contextId, role: Role.USER }, parts, PERSON);
}

type Who = MessageInitShape<typeof ParticipantSchema>;
type Between = MessageInitShape<typeof BetweenSpacesSchema>;

export const PERSON: Who = { kind: Participant_Kind.HUMAN };

export const theBot = (botId: string): Who => ({ kind: Participant_Kind.BOT, botId, displayName: botName(botId) });

function leadOf({ leadBotId }: Pick<Space, "leadBotId">): Who {
  return leadBotId === "" ? { kind: Participant_Kind.SUPERAGENT } : theBot(leadBotId);
}

/** Who said it, by the name that agents know them by. */
export function speakerOf({ metadata }: Message): { botId: string; name: string } {
  const { kind, botId, displayName } = fromJson(ParticipantSchema, metadata?.[PARTICIPANT] ?? {});
  const name = { [Participant_Kind.HUMAN]: "The person", [Participant_Kind.SUPERAGENT]: "The SuperAgent" };
  return { botId, name: name[kind as keyof typeof name] ?? displayName };
}

export const wordsOf = ({ parts }: Message): string =>
  parts.flatMap(({ content }) => (content.case === "text" ? [content.value] : [])).join("\n\n");

/** A lead that only uses a tool says nothing. */
function inWords(...[init, text, who, between]: Parameters<typeof spoken>): Message | undefined {
  return isNothing(text) ? undefined : spoken(init, text, who, between);
}

export function spoken(
  init: MessageInitShape<typeof MessageSchema>,
  text: string,
  who: Who,
  between?: Between,
): Message {
  return message(init, [textPart(text)], who, between);
}

function message(init: MessageInitShape<typeof MessageSchema>, parts: Part[], who: Who, between?: Between): Message {
  const metadata = {
    [PARTICIPANT]: toJson(ParticipantSchema, create(ParticipantSchema, who)),
    ...(between && { [BETWEEN]: toJson(BetweenSpacesSchema, create(BetweenSpacesSchema, between)) }),
  };
  return create(MessageSchema, { ...init, parts, metadata });
}
