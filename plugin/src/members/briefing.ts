// What an agent is told when the person writes to a member of a Space: the member what was said there before, and the lead what
// the person said to that member. Neither sees the other's conversation.

import type { Message } from "@appxshell/dsh-protocol/a2a";
import { createUserMessage, type UserMessage } from "@deepseek-ai/dsh-llm";

import { type BotId, botName } from "../roster/bots.ts";
import { speakerOf, wordsOf } from "../timeline/messages.ts";

/** Marks what a lead is told of what the person said to somebody else. */
export const SOURCE = "dsh-shell-aside";

declare module "@deepseek-ai/dsh-llm/types" {
  interface MessageSourceMap {
    [SOURCE]: { readonly kind: typeof SOURCE; readonly form: "relay" };
  }
}

/** How much of what was said before a member is given, in characters. */
const MOST = 12_000;

/** Nothing when this Bot knows all of it: what was said before it last spoke here, it has been told then. */
export function before(messages: readonly Message[], bot: BotId): string | undefined {
  const last = messages.findLastIndex((message) => speakerOf(message).botId === bot);
  const lines = messages.slice(last + 1).flatMap((message) => {
    const words = wordsOf(message);
    return words === "" ? [] : [`${speakerOf(message).name}: ${words}`];
  });
  if (lines.length === 0) return undefined;
  const all = lines.join("\n\n");
  const text = all.length > MOST ? `…${all.slice(-MOST)}` : all;
  return (
    "What was said in this Space before, for you to know what it is about. It is not addressed to you:\n\n" +
    `${text}\n\nAnd this the person now says to you themselves:`
  );
}

export function aside(bots: readonly BotId[], text: string): UserMessage {
  const names = bots.map(botName).join(" and ");
  const parts = [`The person wrote this to ${names} themselves, and reads what ${names} answers:`, text];
  return createUserMessage({
    content: parts.map((part) => ({ type: "text" as const, text: part })),
    source: { kind: SOURCE, form: "relay" },
  });
}
