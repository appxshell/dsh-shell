// What dsh's log of a session has of what was said in a Space, as A2A's messages. The rest of it isn't for the person:
// reasoning, tools, and what dsh, a member or we tell the lead.

import { type Message, MessageSchema, Role } from "@appxshell/dsh-protocol/a2a";
import { Participant_Kind, ParticipantSchema, type Space } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

import { botName } from "../roster/bots.ts";
import { textOf, textPart } from "../tasks/index.ts";

/** Where a message's metadata holds its `Participant`. */
const PARTICIPANT = "dsh.participant";

/** What the person or the lead said with this event, if that is what it is. */
export function said({ id: contextId, leadBotId }: Space, event: SessionEvent): Message | undefined {
  // Upstream's compaction writes messages anew, in place of those that were said.
  if (!("surfaceOp" in event) || event.surfaceOp !== "append") return undefined;
  if (event.type === "user/message") {
    const { id, source, content } = event.data;
    if (source.kind !== "user") return undefined;
    // Whoever sent it to dsh gave it an id of their own, and knows it by that.
    const messageId = "rpcId" in source ? source.rpcId : id;
    return message({ messageId, contextId, role: Role.USER }, textOf(content), { kind: Participant_Kind.HUMAN });
  }
  if (event.type === "assistant/message") {
    const { id: messageId, content } = event.data.message;
    return message(
      { messageId, contextId, role: Role.AGENT },
      textOf(content),
      leadBotId === ""
        ? { kind: Participant_Kind.SUPERAGENT }
        : { kind: Participant_Kind.BOT, botId: leadBotId, displayName: botName(leadBotId) },
    );
  }
  return undefined;
}

function message(
  init: MessageInitShape<typeof MessageSchema>,
  text: string,
  participant: MessageInitShape<typeof ParticipantSchema>,
): Message | undefined {
  // A lead that only uses a tool says nothing.
  if (text.trim() === "") return undefined;
  const metadata = { [PARTICIPANT]: toJson(ParticipantSchema, create(ParticipantSchema, participant)) };
  return create(MessageSchema, { ...init, parts: [textPart(text)], metadata });
}
