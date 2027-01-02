// What the protocol's lists are read from: every Space that a Bot leads, and every task. In memory, and in dsh's storage
// for the next start. What was said stays in dsh's session logs.

import { EventEmitter } from "node:events";

import { type Message, type Task, TaskSchema } from "@appxshell/dsh-protocol/a2a";
import { type Space, SpaceSchema, type SyncFrame, SyncFrameSchema } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { Domain, DomainFacility, DomainSpec } from "@deepseek-ai/dsh-storage-domain";
import * as z from "zod";

import { DEFAULT_SPACE, defaultSpace } from "../spaces/index.ts";
import { hasEnded, restarted } from "../tasks/index.ts";

const RECORDS = {
  name: "dsh_shell",
  version: 1,
  layout: "per-record",
  tables: {
    /** A Space as proto JSON, when it began, and the Bot of each session in which a member has worked there. */
    spaces: {
      valueSchema: z.object({
        space: z.json(),
        began: z.number(),
        agents: z.record(z.string(), z.string()).optional(),
      }),
    },
    /** A2A's `Task` as proto JSON. */
    tasks: { valueSchema: z.json() },
  },
} as const satisfies DomainSpec;

/** A newer version of the plugin may have written more than this one knows. */
const FROM_ANY_VERSION = { ignoreUnknownFields: true };

export class Records {
  /** Says `change` with a `SyncFrame` whenever a Space or a task is new or different. */
  readonly changes = new EventEmitter<{ change: [SyncFrame] }>();

  readonly #domain: Domain<typeof RECORDS>;
  readonly #failed: (error: unknown) => void;
  readonly #spaces = new Map<string, { space: Space; began: number; agents: Record<string, string> }>();
  readonly #tasks = new Map<string, Task>();

  private constructor(domain: Domain<typeof RECORDS>, failed: (error: unknown) => void) {
    this.#domain = domain;
    this.#failed = failed;
  }

  /**
   * Reads what earlier runs of dsh left. `failed` hears of a change that can't be written; it still counts until dsh
   * stops.
   */
  static async open(storage: DomainFacility, failed: (error: unknown) => void): Promise<Records> {
    const records = new Records(await storage.open(RECORDS), failed);
    for (const [id, { space, began, agents = {} }] of records.#domain.table("spaces").entries()) {
      records.#spaces.set(id, { space: fromJson(SpaceSchema, space, FROM_ANY_VERSION), began, agents });
    }
    for (const [, value] of records.#domain.table("tasks").entries()) {
      const task = fromJson(TaskSchema, value, FROM_ANY_VERSION);
      const now = hasEnded(task) ? task : restarted(task);
      if (now === task) records.#tasks.set(task.id, task);
      else records.saveTask(now);
    }
    return records;
  }

  /** The default Space, then the others, the newest first. */
  spaces(): Space[] {
    const others = [...this.#spaces.values()].toSorted((one, other) => other.began - one.began);
    return [defaultSpace(), ...others.map(({ space }) => space)];
  }

  space(id: string): Space | undefined {
    return id === DEFAULT_SPACE ? defaultSpace() : this.#spaces.get(id)?.space;
  }

  tasks(): IterableIterator<Task> {
    return this.#tasks.values();
  }

  task(id: string): Task | undefined {
    return this.#tasks.get(id);
  }

  /** The Bot of each session in which a member works, or has worked, in a Space: also of those that were taken out. */
  agents(spaceId: string): Readonly<Record<string, string>> {
    return this.#spaces.get(spaceId)?.agents ?? {};
  }

  saveSpace(space: Space, agents = this.agents(space.id)): void {
    const began = this.#spaces.get(space.id)?.began ?? Date.now();
    this.#spaces.set(space.id, { space, began, agents });
    const json = { space: toJson(SpaceSchema, space), began, agents: { ...agents } };
    this.#tell(this.#domain.table("spaces").put(space.id, json), { case: "space", value: space });
  }

  saveTask(task: Task): void {
    this.#tasks.set(task.id, task);
    const written = this.#domain.table("tasks").put(task.id, toJson(TaskSchema, task));
    this.#tell(written, { case: "a2a", value: { payload: { case: "task", value: task } } });
  }

  /** Tells of a message that was just said. The logs keep it, not the records. */
  tell(message: Message): void {
    const payload = { case: "a2a", value: { payload: { case: "message", value: message } } } as const;
    this.changes.emit("change", create(SyncFrameSchema, { payload }));
  }

  close(): Promise<void> {
    return this.#domain.close();
  }

  /**
   * Tells of a change once it is written, so that nobody hears of what the next start won't know. In order: dsh writes
   * one after another.
   */
  #tell(written: Promise<void>, payload: MessageInitShape<typeof SyncFrameSchema>["payload"]): void {
    const frame = create(SyncFrameSchema, { payload });
    void written.catch(this.#failed).then(() => this.changes.emit("change", frame));
  }
}
