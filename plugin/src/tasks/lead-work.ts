// The work of a Space's lead as a task: what the person asked for, from the moment it takes more than an answer. That is
// when the lead of a Space puts a member to work, and when any lead has a decision for the person or hands something over.
// It ends once the lead has nothing more to do and no member works.

import type { Artifact, Part, Task } from "@appxshell/dsh-protocol/a2a";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";

import { decisionIn, waitingIn } from "../decisions/parts.ts";
import type { Records } from "../records/index.ts";
import type { BotId } from "../roster/bots.ts";
import { hasEnded, interrupted, open, produced, stop, told, waiting, whyItFailed, working } from "./index.ts";

/** A title is one line on a card. */
const TITLE_LENGTH = 80;

export class LeadWork {
  /** What the person said last. */
  asked = "";
  /** How the lead's last turn ended. */
  lastTurn: TurnEndReason = { kind: "completed" };

  readonly #records: Records;
  readonly #spaceId: string;
  readonly #bot: BotId | undefined;
  readonly #isIdle: () => boolean;
  #busy = 0;
  #id: string | undefined;

  /** The Space's `lead` is none when it is the SuperAgent. `task` is the id of the one it is at already, if any. */
  constructor(records: Records, space: { id: string; lead?: BotId }, isIdle: () => boolean, task?: string) {
    this.#records = records;
    this.#spaceId = space.id;
    this.#bot = space.lead;
    this.#isIdle = isIdle;
    this.#id = task;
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

  /** Ends the work when nothing of it is left. */
  settle(): void {
    const task = this.#current();
    if (task === undefined || this.#busy > 0 || waitingIn(task).length > 0 || !this.#isIdle()) return;
    this.#records.saveTask(ended(task, this.lastTurn));
  }

  #current(): Task | undefined {
    const task = this.#id === undefined ? undefined : this.#records.task(this.#id);
    return task === undefined || hasEnded(task) ? undefined : task;
  }

  /** The work under way, begun now when there is none. */
  #task(): Task {
    const current = this.#current();
    if (current !== undefined) return current;
    const task = told(open({ spaceId: this.#spaceId, bot: this.#bot, title: title(this.asked) }), this.asked);
    this.#id = task.id;
    this.#records.saveTask(task);
    return task;
  }
}

function ended(task: Task, turn: TurnEndReason): Task {
  // Upstream says "aborted" both when the person stopped the lead and when dsh itself stops.
  if (turn.kind === "aborted" && turn.reason.kind === "disposed") return interrupted(task);
  return stop(task, turn.kind, whyItFailed(turn));
}

function title(asked: string): string {
  const [line = ""] = asked.trim().split("\n", 1);
  // By character as people see them, so that none is cut in half.
  const characters = [...new Intl.Segmenter().segment(line)].map(({ segment }) => segment);
  return characters.length > TITLE_LENGTH ? `${characters.slice(0, TITLE_LENGTH - 1).join("")}…` : line;
}
