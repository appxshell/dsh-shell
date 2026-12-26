// The work of a Space's lead as a task: what the person asked for, from the moment it takes more than an answer. That is
// when the lead of a Space puts a member to work, and when any lead has a decision for the person or hands something over.
// It ends once the lead has nothing more to do and no member works.

import type { Artifact, Part, Task } from "@appxshell/dsh-protocol/a2a";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";

import type { Records } from "../records/index.ts";
import type { BotId } from "../roster/bots.ts";
import { hasEnded, interrupted, open, produced, stop, waiting, working } from "./index.ts";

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
  readonly #open = new Map<symbol, Part[]>();
  #busy = 0;
  #id: string | undefined;

  /** `bot` is the lead, none when it is the SuperAgent. */
  constructor(records: Records, spaceId: string, bot: BotId | undefined, isIdle: () => boolean) {
    this.#records = records;
    this.#spaceId = spaceId;
    this.#bot = bot;
    this.#isIdle = isIdle;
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

  /** The person has something to decide until the function it returns is called. */
  ask(parts: Part[]): () => void {
    const id = Symbol("decision");
    this.#open.set(id, parts);
    this.#showWaiting();
    return () => {
      this.#open.delete(id);
      this.#showWaiting();
      this.settle();
    };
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
    if (task === undefined || this.#busy > 0 || this.#open.size > 0 || !this.#isIdle()) return;
    this.#records.saveTask(ended(task, this.lastTurn));
  }

  #showWaiting(): void {
    const parts = [...this.#open.values()].flat();
    const task = this.#task();
    this.#records.saveTask(parts.length > 0 ? waiting(task, parts) : working(task));
  }

  #current(): Task | undefined {
    const task = this.#id === undefined ? undefined : this.#records.task(this.#id);
    return task === undefined || hasEnded(task) ? undefined : task;
  }

  /** The work under way, begun now when there is none. */
  #task(): Task {
    const current = this.#current();
    if (current !== undefined) return current;
    const task = open({ spaceId: this.#spaceId, bot: this.#bot, title: title(this.asked), instructions: this.asked });
    this.#id = task.id;
    this.#records.saveTask(task);
    return task;
  }
}

function ended(task: Task, turn: TurnEndReason): Task {
  // Upstream says "aborted" both when the person stopped the lead and when dsh itself stops.
  if (turn.kind === "aborted" && turn.reason.kind === "disposed") return interrupted(task);
  return stop(task, turn.kind, turn.kind === "error" ? turn.error.message : undefined);
}

function title(asked: string): string {
  const [line = ""] = asked.trim().split("\n", 1);
  // By character as people see them, so that none is cut in half.
  const characters = [...new Intl.Segmenter().segment(line)].map(({ segment }) => segment);
  return characters.length > TITLE_LENGTH ? `${characters.slice(0, TITLE_LENGTH - 1).join("")}…` : line;
}
