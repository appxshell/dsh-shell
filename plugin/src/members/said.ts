// What the person and a member say to each other. It is in the log of the lead's session, where the timeline is read from: as
// a record of ours, which dsh keeps and no agent sees.

import { type Message, MessageSchema } from "@appxshell/dsh-protocol/a2a";
import { fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import { appendPluginRecord, pluginRecordOf } from "@deepseek-ai/dsh-session-store";

const SAID = "plugin:dsh-shell/said";

declare module "@deepseek-ai/dsh-session/types" {
  interface PluginRecordMap {
    /** A2A's `Message` as proto JSON. */
    [SAID]: JsonValue;
  }
}

export function keepSaid(lead: Session, message: Message): void {
  appendPluginRecord(lead, SAID, toJson(MessageSchema, message));
}

export function saidIn(event: SessionEvent): Message | undefined {
  const record = pluginRecordOf(event);
  return record?.type === SAID
    ? fromJson(MessageSchema, record.data as JsonValue, { ignoreUnknownFields: true })
    : undefined;
}
