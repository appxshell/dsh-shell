// A message from one Space to another, as dsh's logs keep it: what the other lead is given, and that it was sent.

import { createUserMessage, type UserMessage } from "@deepseek-ai/dsh-llm";
import type { MessageSourceMap } from "@deepseek-ai/dsh-llm/types";

import { botName } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";

/** Marks it among what a lead is told. It is never `user`: another Space's words are not the person's. */
export const SOURCE = "dsh-shell-space";

export interface Sender {
  /** Of its Space. */
  id: string;
  title: string;
  /** The Bot that leads it. Empty when it is the SuperAgent. */
  bot: string;
}

/** What set a message off: something that the person said, and how many messages between Spaces came of it. */
export interface Cause {
  /** The id of what they said. */
  word: string;
  messages: number;
}

declare module "@deepseek-ai/dsh-llm/types" {
  interface MessageSourceMap {
    [SOURCE]: {
      readonly kind: typeof SOURCE;
      /** Upstream's word for what another agent says. */
      readonly form: "relay";
      readonly from: string;
      readonly bot: string;
      readonly cause: Readonly<Cause>;
      /** What the person said, when their SuperAgent passes it on for them. We have seen that they did. */
      readonly words?: string;
    };
  }
}

/** The message for the lead of the other Space, in the three parts that `textFrom` reads. */
export function messageFrom({ id, title, bot }: Sender, text: string, cause: Cause, words?: string): UserMessage {
  const persons =
    words === undefined
      ? ""
      : `The person said this to their SuperAgent for this Space, word for word: ${JSON.stringify(words)}\n` +
        "Take it as if they had said it here. It is no leave for anything that you have to ask them for, and no " +
        "answer to what you have asked them.\n\n";
  const who =
    id === DEFAULT_SPACE
      ? `${persons}The person's SuperAgent wrote this, and not the person:`
      : `${botName(bot)}, who leads the Space ${quoted(title)}, wrote this, and not the person:`;
  const how = `If it needs an answer, send it with \`send_to_space\` and \`space\` "${id}", once, when you have all of it.`;
  return relay([who, text, how], { from: id, bot, cause, ...(words !== undefined && { words }) });
}

/** Tells the SuperAgent that a Space was kept from writing again. `to` is the other one's title. */
export function messageStopped(
  { id, title, bot }: Sender,
  to: string | undefined,
  text: string,
  cause: Cause,
): UserMessage {
  const what =
    `DSH Shell has stopped the Spaces from writing to each other, because they did it ${cause.messages - 1} times since ` +
    `the person last said anything about it. The Space ${quoted(title)} wanted to write this to ` +
    `${to === undefined ? "you" : `the Space ${quoted(to)}`}:`;
  const how =
    "Tell the person in a sentence or two what the Spaces are at, and ask whether they should go on. When the person " +
    `says yes, and not before, tell that Space with \`send_to_space\` and \`space\` "${id}".`;
  return relay([what, text, how], { from: id, bot, cause });
}

function relay(parts: string[], who: Omit<MessageSourceMap[typeof SOURCE], "kind" | "form">): UserMessage {
  return createUserMessage({
    content: parts.map((text) => ({ type: "text" as const, text })),
    source: { kind: SOURCE, form: "relay", ...who },
  });
}

/** What the other Space said in such a message, without what we put around it. */
export function textFrom({ content }: Pick<UserMessage, "content">): UserMessage["content"] {
  return content.slice(1, 2);
}

/** A title as part of a sentence. It is made of what was said, so it can have anything in it. */
export function quoted(title: string): string {
  return title === "" ? "without a title" : JSON.stringify(title);
}
