// The work that the SuperAgent hands to a Bot as a task, from the moment the Bot starts until it stops. A Bot that gets
// a message after that starts again, which is another task.

import type { Message, Task } from "@appxshell/dsh-protocol/a2a";
import type { Spending } from "@appxshell/dsh-protocol/dsh";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";
import type { SubagentRunEndInfo } from "@deepseek-ai/dsh-subagent";

import type { Records } from "../records/index.ts";
import type { BotId } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { cardAt, cardOf } from "../timeline/messages.ts";
import { detailsOf, end, open, told, whyItFailed, withSpent } from "./index.ts";
import { Words } from "./words.ts";

interface Handed {
  /** The session that the Bot works in. */
  session: string;
  bot: BotId;
  title: string;
  /** Where the log of the SuperAgent was when the Bot began. */
  place: string;
}

export class HandedWork {
  readonly bot: BotId;
  /** How the Bot's last turn ended. */
  lastTurn: TurnEndReason = { kind: "completed" };

  readonly #records: Records;
  #task: Task;
  /** The task of the Bot's run before this one. */
  readonly #earlier: string[];
  readonly #words = new Words();

  constructor(records: Records, { session, bot, title, place }: Handed) {
    // Numbered, so that the earlier ones are found, also after dsh has started again.
    let run = 1;
    while (records.task(`${session}-${run}`) !== undefined) run += 1;
    this.bot = bot;
    this.#records = records;
    this.#earlier = run > 1 ? [`${session}-${run - 1}`] : [];
    const id = `${session}-${run}`;
    const messageId = cardAt(place, id);
    this.#task = open({ id, spaceId: DEFAULT_SPACE, bot, title, messageId });
    records.saveTask(this.#task);
    records.tell(cardOf(this.#task, messageId));
  }

  /** Of the task. */
  get id(): string {
    return this.#task.id;
  }

  /** The Bot is told what to do, or more about it: by the SuperAgent, or by the person. */
  hear(message: Message, fromPerson: boolean): void {
    this.#add(fromPerson ? this.#words.asked(message) : [message]);
  }

  /** The Bot says something, which has this content. */
  say(message: Message, content: readonly ContentBlock[]): void {
    this.#add(this.#words.said(message, content));
  }

  spend(spent: Spending): void {
    this.#save(withSpent(this.#task, spent));
  }

  finish(info: SubagentRunEndInfo): void {
    this.#save(end(this.#task, info, whyItFailed(this.lastTurn)));
  }

  #add(messages: Message[]): void {
    if (messages.length > 0) this.#save(told(this.#task, messages, this.#earlier));
  }

  #save(task: Task): void {
    this.#task = task;
    this.#records.saveTask(task);
  }
}

/** The session of the Bot that the SuperAgent handed a task to. None for a lead's own task. */
export function sessionOf(task: Task): string | undefined {
  if (task.contextId !== DEFAULT_SPACE || detailsOf(task).botId === "") return undefined;
  return task.id.slice(0, task.id.lastIndexOf("-"));
}
