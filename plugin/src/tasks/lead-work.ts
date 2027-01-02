// The work of a Space's lead as a task: what the person asked for, from the moment it takes more than an answer. That is
// when the lead of a Space puts a member to work, and when any lead has a decision for the person or hands something over.
// It ends once the lead has nothing more to do and no member works, or once the person has stopped it.

import type { Artifact, Message, Part, Task } from "@appxshell/dsh-protocol/a2a";
import type { Spending } from "@appxshell/dsh-protocol/dsh";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";

import { decisionIn, waitingIn } from "../decisions/parts.ts";
import type { Records } from "../records/index.ts";
import type { BotId } from "../roster/bots.ts";
import { plus } from "../spending/index.ts";
import { cardAt, cardOf } from "../timeline/messages.ts";
import {
  cut,
  hasEnded,
  interrupted,
  open,
  produced,
  stop,
  told,
  waiting,
  whyItFailed,
  withResult,
  withSpent,
  working,
} from "./index.ts";
import { Words } from "./words.ts";

/** A title is one line on a card. */
const TITLE_LENGTH = 80;

/** What `LeadWork` asks its lead's agent. */
export interface Lead {
  /** The Space's. */
  id: string;
  /** None when it is the SuperAgent. */
  bot?: BotId;
  isIdle: () => boolean;
  /** Where its log is now. */
  place: () => string;
}

export class LeadWork {
  readonly #records: Records;
  readonly #lead: Lead;
  /** What the lead heard last from the person or another Space. */
  #asked: Message | undefined;
  /** What the schedule is for that it is from, if it is from one. */
  #about = "";
  /** What the lead has used since then without being at a task. It counts for the task that comes of it. */
  #spent: Spending | undefined;
  #lastTurn: TurnEndReason = { kind: "completed" };
  #words = new Words();
  /** The ids of what the person says about the task, until the lead hears it. */
  readonly #addressed = new Set<string>();
  #busy = 0;
  #id: string | undefined;
  /** The person has stopped it. It ends when the members have, and when the turn that the lead was in is over. */
  #stopped: "in a turn" | "between turns" | undefined;

  /** `task` is the id of the one that the lead is at already, if any. */
  constructor(records: Records, lead: Lead, task?: string) {
    this.#records = records;
    this.#lead = lead;
    this.#id = task;
  }

  /** The lead hears something from the person, or another Space, or what a schedule is for that is due: `about`. */
  hear(message: Message, about = ""): void {
    this.#asked = message;
    this.#about = about;
    this.#spent = undefined;
    if (this.#addressed.delete(message.messageId)) this.#add(this.#words.asked(message));
  }

  /** The lead says something, which has this content. */
  say(message: Message, content: readonly ContentBlock[]): void {
    this.#add(this.#words.said(message, content));
  }

  /** What the person is about to say with this id is about the task. */
  address(messageId: string): void {
    this.#addressed.add(messageId);
  }

  /** Adds what was done in the task to its story, also right after its end. */
  note(message: Message): void {
    const task = this.#id === undefined ? undefined : this.#records.task(this.#id);
    if (task !== undefined) this.#records.saveTask(told(task, [message]));
  }

  /** By the lead or a member, while it is at a task. */
  spend(spent: Spending): void {
    const task = this.#current();
    if (task === undefined) this.#spent = plus(this.#spent, spent);
    else this.#records.saveTask(withSpent(task, spent));
  }

  turnEnded(reason: TurnEndReason): void {
    this.#lastTurn = reason;
    if (this.#stopped === "in a turn") this.#stopped = "between turns";
    if (this.#stopped !== undefined) this.settle();
  }

  /** Something is under way that the work doesn't end before: a member at work, or a file being copied. */
  begin(): Task {
    this.#busy += 1;
    return this.#task();
  }

  finish(): void {
    this.#busy -= 1;
    this.settle();
  }

  /** The person has something to decide, until the request that it is from is `answered`. */
  ask(decisions: Part[]): void {
    const task = this.#task();
    this.#records.saveTask(waiting(task, [...waitingIn(task), ...decisions]));
  }

  answered(requestId: string): void {
    const task = this.#current();
    if (task === undefined) return;
    const before = waitingIn(task);
    const left = before.filter((part) => decisionIn(part).requestId !== requestId);
    if (left.length === before.length) return;
    this.#records.saveTask(left.length > 0 ? waiting(task, left) : working(task));
    this.settle();
  }

  /** Adds something made to the work, which doesn't end before that. */
  async produce(make: (task: Task) => Promise<Artifact>): Promise<void> {
    const begun = this.begin();
    try {
      const artifact = await make(begun);
      this.#records.saveTask(produced(this.#records.task(begun.id) ?? begun, artifact));
    } finally {
      this.finish();
    }
  }

  /** The person stops this task. Whoever works on it has to be stopped as well. False when it is none of the lead's now. */
  stop(task: Task): boolean {
    if (this.#current()?.id !== task.id) return false;
    this.#stopped = this.#lead.isIdle() ? "between turns" : "in a turn";
    return true;
  }

  /** Ends the work when nothing of it is left. */
  settle(): void {
    const task = this.#current();
    if (task === undefined || this.#busy > 0) return;
    if (this.#stopped === "between turns") {
      this.#records.saveTask(stop(task, "aborted"));
    } else if (this.#stopped === undefined && waitingIn(task).length === 0 && this.#lead.isIdle()) {
      this.#records.saveTask(ended(task, this.#lastTurn, this.#words.last));
    }
  }

  #add(messages: Message[]): void {
    const task = this.#current();
    if (task !== undefined && messages.length > 0) this.#records.saveTask(told(task, messages));
  }

  #current(): Task | undefined {
    const task = this.#id === undefined ? undefined : this.#records.task(this.#id);
    return task === undefined || hasEnded(task) ? undefined : task;
  }

  /** The work under way, begun now when there is none. */
  #task(): Task {
    const current = this.#current();
    if (current !== undefined) return current;
    const { id: spaceId, bot, place } = this.#lead;
    const id = crypto.randomUUID();
    const messageId = cardAt(place(), id);
    const asked = this.#asked === undefined ? [] : [this.#asked];
    const title = this.#about || titleOf(this.#asked);
    const begun = told(open({ id, spaceId, bot, title, messageId }), asked);
    const task = this.#spent === undefined ? begun : withSpent(begun, this.#spent);
    this.#id = id;
    this.#words = new Words();
    this.#stopped = undefined;
    this.#records.saveTask(task);
    this.#records.tell(cardOf(task, messageId));
    return task;
  }
}

function ended(task: Task, turn: TurnEndReason, result: string): Task {
  // Upstream says "aborted" both when the person stopped the lead and when dsh itself stops.
  if (turn.kind === "aborted" && turn.reason.kind === "disposed") return interrupted(task);
  return stop(turn.kind === "completed" ? withResult(task, result) : task, turn.kind, whyItFailed(turn));
}

/** The first line of what was asked. */
function titleOf(asked: Message | undefined): string {
  const content = asked?.parts[0]?.content;
  const [line = ""] = content?.case === "text" ? content.value.trim().split("\n", 1) : [];
  return cut(line, TITLE_LENGTH);
}
