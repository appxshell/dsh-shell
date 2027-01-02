// The work that the SuperAgent hands to a Bot as a task, from the moment the Bot starts until it stops. A Bot that gets
// a message after that starts again, which is another task.

import type { Task } from "@appxshell/dsh-protocol/a2a";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";
import type { SubagentRunEndInfo } from "@deepseek-ai/dsh-subagent";

import type { Records } from "../records/index.ts";
import type { BotId } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { end, open, told, whyItFailed } from "./index.ts";

export class HandedWork {
  /** How the Bot's last turn ended. */
  lastTurn: TurnEndReason = { kind: "completed" };

  readonly #records: Records;
  #task: Task;
  /** The task of the Bot's run before this one. */
  readonly #earlier: string[];

  /** `session` is the one that the Bot works in. */
  constructor(records: Records, session: string, bot: BotId, title: string) {
    // Numbered, so that the earlier ones are found, also after dsh has started again.
    let run = 1;
    while (records.task(`${session}-${run}`) !== undefined) run += 1;
    this.#records = records;
    this.#earlier = run > 1 ? [`${session}-${run - 1}`] : [];
    this.#task = open({ id: `${session}-${run}`, spaceId: DEFAULT_SPACE, bot, title });
    records.saveTask(this.#task);
  }

  /** The Bot is told what to do, or more about it. */
  hear(text: string): void {
    this.#save(told(this.#task, text, this.#earlier));
  }

  finish(info: SubagentRunEndInfo): void {
    this.#save(end(this.#task, info, whyItFailed(this.lastTurn)));
  }

  #save(task: Task): void {
    this.#task = task;
    this.#records.saveTask(task);
  }
}
