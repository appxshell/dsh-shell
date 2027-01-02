// What Spaces do at set times. Upstream keeps the schedules, and tells the lead's session when one is due. Here they are
// tied to our Spaces, and given to the person in the protocol's words.

import { EventEmitter } from "node:events";

import {
  type CreateScheduleRequest,
  type Schedule,
  Schedule_State as State,
  type Schedules as All,
  ScheduleSchema,
  SchedulesSchema,
  type Timing,
  type UpdateScheduleRequest,
} from "@appxshell/dsh-protocol/dsh";
import { create, equals } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { Context } from "@deepseek-ai/cordis";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type {
  ScheduleCatalogEntry,
  ScheduleEditRequest,
  SchedulePatch,
  ScheduleService,
  ScheduleTiming,
} from "@deepseek-ai/dsh-schedule";
import type { ScheduleId } from "@deepseek-ai/dsh-schedule/client";
import type { Session, SessionId } from "@deepseek-ai/dsh-session";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

import type { Records } from "../records/index.ts";
import { DEFAULT_SPACE, inUse } from "../spaces/index.ts";
import { defaultSession, findDefault, inject as MAKES, spaceOf } from "../spaces/sessions.ts";
import { fromUpstream, inEnglish, toUpstream } from "./timing.ts";

/** The services of dsh that `Schedules` uses. */
export const inject = MAKES;

/** What is said of one that doesn't go on. */
const ADDED: Readonly<Record<State, string>> = {
  [State.UNSPECIFIED]: "",
  [State.ACTIVE]: "",
  [State.PAUSED]: ", paused by the person",
  [State.ENDED]: ", over",
};

const STATES = { active: State.ACTIVE, paused: State.PAUSED, ended: State.ENDED } as const;

export class Schedules {
  /** Says `change` with all of them when one has come, gone or changed, here or by an agent. */
  readonly changes = new EventEmitter<{ change: [All] }>();

  readonly #ctx: Context;
  readonly #records: Records;
  /** Not every dsh has it, and the rest of the app goes on without it. */
  #upstream: ScheduleService | undefined;
  #all: All = create(SchedulesSchema);
  /** One reading after another, so that the last one told is the latest. */
  #reading: Promise<void> = Promise.resolve();

  constructor(ctx: Context, records: Records) {
    this.#ctx = ctx;
    this.#records = records;
    ctx.inject(["schedule"], (inner) => {
      this.#upstream = inner.schedule;
      const read = () => {
        this.#read().catch((error: unknown) => ctx.logger.error("The schedules can't be read", error));
      };
      inner.on("schedule/changed", read);
      read();
      inner.effect(() => () => (this.#upstream = undefined), "dsh-shell: schedules");
    });
  }

  async list(): Promise<All> {
    await this.#read();
    return this.#all;
  }

  /** What these are for, as far as they are still there. */
  titleOf(ids: readonly string[]): string {
    const those = this.#all.schedules.filter(({ id }) => ids.includes(id));
    return those.map(({ title }) => title).join(" · ");
  }

  /** What the lead of a Space has to know before it says anything. Not when each is next, which would change every time. */
  toldTo(session: Session): string {
    const list = this.#of(session).map(
      ({ id, title, timing, state }) =>
        `- ${id}: ${JSON.stringify(title)}, ${timing === undefined ? "" : inEnglish(timing)}${ADDED[state]}`,
    );
    return list.length === 0 ? "" : `What this Space does at set times, by id:\n${list.join("\n")}`;
  }

  isOf(session: Session, id: string): boolean {
    return this.#of(session).some((schedule) => schedule.id === id);
  }

  #of(session: Session): Schedule[] {
    const presets: AgentPresetRegistry = this.#ctx.agentPresets;
    const space = spaceOf(presets, session)?.id;
    return this.#all.schedules.filter(({ spaceId }) => spaceId === space);
  }

  async create({ spaceId, title, instruction, timing }: CreateScheduleRequest): Promise<Schedule> {
    const space = this.#records.space(spaceId);
    if (space === undefined) throw invalid(`There is no space "${spaceId}"`);
    inUse(space);
    const sessionId = await this.#session(spaceId);
    const request = {
      title,
      prompt: instruction,
      timing: upstreams(timing),
      target: { kind: "session", sessionId },
    } as const;
    // With the lead's own session, upstream doesn't tell the lead of it: it sees what there is before each turn.
    const { id } = await refusing(this.#service().create(request, sessionId));
    return this.#find(id);
  }

  async update({ scheduleId, title, instruction, timing, paused }: UpdateScheduleRequest): Promise<Schedule> {
    const patch: SchedulePatch = {
      ...(title !== undefined && { title }),
      ...(instruction !== undefined && { prompt: instruction }),
      ...(timing !== undefined && { timing: upstreams(timing) }),
      ...(paused !== undefined && { active: !paused }),
    };
    await this.#edit(scheduleId, { action: "update", patch });
    return this.#find(scheduleId);
  }

  /** Before a Space is put away, which makes upstream delete all that aren't paused. */
  async pauseAll(spaceId: string): Promise<void> {
    if (this.#upstream === undefined) return;
    const { schedules } = await this.list();
    const active = schedules.filter((schedule) => schedule.spaceId === spaceId && schedule.state === State.ACTIVE);
    await Promise.all(active.map(({ id }) => this.#edit(id, { action: "update", patch: { active: false } })));
  }

  async run(id: string): Promise<Schedule> {
    this.#inUse(await this.#find(id));
    const result = await this.#service().run({ id: id as ScheduleId });
    if ("code" in result && result.code === "schedule_execution_pending") {
      throw new RemoteError("UnsupportedOperationError", "The Space is at it already", {});
    }
    return this.#find(id);
  }

  /** One that is gone by now is fine too. */
  async delete(id: string): Promise<void> {
    this.#service();
    if (!(await this.list()).schedules.some((schedule) => schedule.id === id)) return;
    await this.#edit(id, { action: "delete" });
  }

  async #edit(id: string, change: { action: "update"; patch: SchedulePatch } | { action: "delete" }): Promise<void> {
    const { spaceId } = this.#inUse(await this.#find(id));
    const request: ScheduleEditRequest = { id: id as ScheduleId, ...change };
    await refusing(this.#service().edit(request, await this.#session(spaceId)));
  }

  async #find(id: string): Promise<Schedule> {
    const found = (await this.list()).schedules.find((schedule) => schedule.id === id);
    if (found === undefined) throw gone(id);
    return found;
  }

  #inUse(schedule: Schedule): Schedule {
    const space = this.#records.space(schedule.spaceId);
    if (space !== undefined) inUse(space);
    return schedule;
  }

  #service(): ScheduleService {
    if (this.#upstream !== undefined) return this.#upstream;
    throw new RemoteError("UnsupportedOperationError", "This dsh can do nothing at set times", {});
  }

  #read(): Promise<void> {
    const before = this.#reading;
    const reading = before.then(async () => {
      const [home, entries] = await Promise.all([findDefault(this.#ctx), this.#upstream?.catalog() ?? []]);
      const schedules = entries.flatMap((entry) => {
        const spaceId = this.#spaceOf(entry, home);
        return spaceId === undefined ? [] : [inWords(entry, spaceId)];
      });
      const now = create(SchedulesSchema, { schedules });
      if (equals(SchedulesSchema, this.#all, now)) return;
      this.#all = now;
      this.changes.emit("change", now);
    });
    this.#reading = reading.catch(() => undefined);
    return reading;
  }

  /** The Space that it is for. None for one that somebody made for another conversation, in dsh's own interface. */
  #spaceOf({ target }: ScheduleCatalogEntry, home: SessionId | undefined): string | undefined {
    if (target.kind !== "session") return undefined;
    return target.sessionId === home ? DEFAULT_SPACE : this.#records.space(target.sessionId)?.id;
  }

  #session(spaceId: string): Promise<SessionId> {
    // A Space that a Bot leads has the id of its one session.
    return spaceId === DEFAULT_SPACE ? defaultSession(this.#ctx) : Promise.resolve(spaceId as SessionId);
  }
}

function inWords(entry: ScheduleCatalogEntry, spaceId: string): Schedule {
  const { id, title, prompt: instruction, status, scheduledAt, lastDelivery } = entry;
  return create(ScheduleSchema, {
    id,
    spaceId,
    title,
    instruction,
    timing: fromUpstream(entry),
    state: STATES[status],
    ...(status === "active" && { nextAt: timestampFromDate(new Date(scheduledAt)) }),
    ...(lastDelivery && { lastAt: timestampFromDate(new Date(lastDelivery.deliveredAt)) }),
  });
}

function upstreams(timing: Timing | undefined): ScheduleTiming {
  const upstream = timing && toUpstream(timing);
  if (upstream === undefined) throw invalid("It doesn't say when");
  return upstream;
}

/** Upstream's refusal of what the person asked for, which has a `code`, as the protocol's. */
async function refusing<Result>(asked: Promise<Result>): Promise<Result> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof Error && error.name === "ScheduleInputError") throw invalid(error.message);
    throw error;
  }
}

const gone = (id: string) => invalid(`There is no schedule "${id}"`);

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
