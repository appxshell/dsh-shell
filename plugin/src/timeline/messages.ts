// What dsh's log of a session has of what was said and handed over in a Space, as A2A's messages. The rest of it isn't for
// the person: reasoning, tools, and what dsh, a member or we tell the lead.

import { type Message, MessageSchema, type Part, Role, type Task } from "@appxshell/dsh-protocol/a2a";
import { BetweenSpacesSchema, Participant_Kind, ParticipantSchema, type Space } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

import { versions } from "../deliverables/index.ts";
import { SOURCE as FROM_A_SPACE, textFrom } from "../delivery/messages.ts";
import { sentIn } from "../delivery/sent.ts";
import { botName } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { textOf, textPart } from "../tasks/index.ts";

/** Where a message's metadata holds its `Participant`. */
const PARTICIPANT = "dsh.participant";
/** And its `BetweenSpaces`. */
const BETWEEN = "dsh.between";

/** What the person, the lead or another Space said with this event, if that is what it is. */
export function said(space: Space, event: SessionEvent): Message | undefined {
  // Upstream's compaction writes messages anew, in place of those that were said.
  if (!("surfaceOp" in event) || event.surfaceOp !== "append") return undefined;
  if (event.type === "user/message") {
    const { id, source, content } = event.data;
    if (source.kind === FROM_A_SPACE) {
      // What the SuperAgent hears from a Space it tells the person itself.
      if (space.id === DEFAULT_SPACE) return undefined;
      const between = { fromSpaceId: source.from, toSpaceId: space.id };
      const init = { messageId: id, contextId: space.id, role: Role.AGENT };
      return inWords(init, textFrom(event.data), leadOf({ leadBotId: source.bot }), between);
    }
    if (source.kind !== "user") return undefined;
    // Whoever sent it to dsh gave it an id of their own, and knows it by that.
    const messageId = "rpcId" in source ? source.rpcId : id;
    return inWords({ messageId, contextId: space.id, role: Role.USER }, content, { kind: Participant_Kind.HUMAN });
  }
  if (event.type === "assistant/message") {
    const { id: messageId, content } = event.data.message;
    return inWords({ messageId, contextId: space.id, role: Role.AGENT }, content, leadOf(space));
  }
  if (event.type === "tool/result") {
    const sent = sentIn(event.data.meta);
    if (sent === undefined) return undefined;
    const between = { fromSpaceId: space.id, toSpaceId: sent.to };
    const init = { messageId: sent.id, contextId: space.id, role: Role.AGENT };
    return inWords(init, [{ type: "text", text: sent.text }], leadOf(space), between);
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
  return message({ messageId, contextId, role: Role.USER }, parts, { kind: Participant_Kind.HUMAN });
}

type Who = MessageInitShape<typeof ParticipantSchema>;
type Between = MessageInitShape<typeof BetweenSpacesSchema>;

function leadOf({ leadBotId }: Pick<Space, "leadBotId">): Who {
  if (leadBotId === "") return { kind: Participant_Kind.SUPERAGENT };
  return { kind: Participant_Kind.BOT, botId: leadBotId, displayName: botName(leadBotId) };
}

function inWords(
  init: MessageInitShape<typeof MessageSchema>,
  content: readonly ContentBlock[],
  who: Who,
  between?: Between,
): Message | undefined {
  const text = textOf(content);
  // A lead that only uses a tool says nothing.
  return text.trim() === "" ? undefined : message(init, [textPart(text)], who, between);
}

function message(init: MessageInitShape<typeof MessageSchema>, parts: Part[], who: Who, between?: Between): Message {
  const metadata = {
    [PARTICIPANT]: toJson(ParticipantSchema, create(ParticipantSchema, who)),
    ...(between && { [BETWEEN]: toJson(BetweenSpacesSchema, create(BetweenSpacesSchema, between)) }),
  };
  return create(MessageSchema, { ...init, parts, metadata });
}
