// What the log of a lead who wrote to another Space keeps of it, beside the tool's result. The timeline is read from it.

import type { JsonValue } from "@bufbuild/protobuf";

export interface Sent {
  /** The id that the message has in the other Space. */
  id: string;
  to: string;
  text: string;
  /** What the person said, when it was passed on for them. */
  words?: string;
}

const SENT = "dshShellSent";

export function noteOf({ id, to, text, words }: Sent): JsonValue {
  return { [SENT]: { id, to, text, ...(words !== undefined && { words }) } };
}

export function sentIn(note: JsonValue | undefined): Sent | undefined {
  // No other tool writes that name.
  return (note as { [SENT]?: Sent } | undefined)?.[SENT];
}
