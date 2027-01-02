// What the SuperAgent's log keeps of a Bot that it drafted, beside the tool's result. The timeline is read from it.

import type { JsonValue } from "@bufbuild/protobuf";

import type { Draft } from "./tools.ts";

export interface Drafted extends Draft {
  /** The id that the Bot gets when the person saves it. */
  botId: string;
}

const DRAFTED = "dshShellBotDraft";

export function noteOf({ botId, name, covers, examples, instructions }: Drafted): JsonValue {
  return { [DRAFTED]: { botId, name, covers, examples, instructions } };
}

export function draftedIn(note: JsonValue | undefined): Drafted | undefined {
  // No other tool writes that name.
  return (note as { [DRAFTED]?: Drafted } | undefined)?.[DRAFTED];
}
