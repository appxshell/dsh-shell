// What the person and the lead of a Space say to each other. dsh's session logs keep it; here it is read from them, told
// as it is said, and added to.

import type { Message } from "@appxshell/dsh-protocol/a2a";
import {
  type ActivitySchema,
  type Space,
  type Step,
  type SyncFrame,
  SyncFrameSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent, AgentStatus, AssistantStreamFrame } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { SessionRequestId } from "@deepseek-ai/dsh-api-session-controller/types";
import type { Session, SessionEvent, SessionId, SessionLogOffset } from "@deepseek-ai/dsh-session";
import type { SessionQueryEngine } from "@deepseek-ai/dsh-session-query";

import { stepIn, stepsIn } from "../activity/index.ts";
import type { Names } from "../activity/steps.ts";
import { answeredIn, callBefore, type Log, STRETCH } from "../decisions/answered.ts";
import type { Records } from "../records/index.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { defaultSession, inject as MAKES, spaceOf } from "../spaces/sessions.ts";
import type { AtWork } from "../tasks/follow.ts";
import { detailsOf, whyItFailed } from "../tasks/index.ts";
import { cardAt, cardOf, handedOver, handoffIn, placeIn, said, settled } from "./messages.ts";

/** The services of dsh that `Timeline` uses. */
export const inject = [...MAKES, "sessionQuery"];

type Payload = MessageInitShape<typeof SyncFrameSchema>["payload"];

/**
 * The events that need others of the log to be told: what the person answered, and what passes between lead and
 * members.
 */
const IN_CONTEXT = new Set<SessionEvent["type"]>(["tool/result", "approval/decided", "user/message"]);

/** What a lead at work is doing. */
interface Work {
  spaceId: string;
  /** What it has begun last, and since it said something. */
  step?: Step;
  /** The message that it is saying, as far as it has come. */
  saying: string;
  /** Why its last turn broke off, if it did. */
  failure: string;
}

interface Parts {
  records: Records;
  atWork: AtWork;
  /** What the ids in a Space stand for. */
  namesIn: (spaceId: string) => Names;
}

export class Timeline {
  readonly #ctx: Context;
  readonly #records: Records;
  readonly #atWork: AtWork;
  readonly #namesIn: Parts["namesIn"];
  /** By the sessions of the leads that are at work. */
  readonly #working = new Map<SessionId, Work>();
  /** What the Bots that the SuperAgent put to work have begun last, by their sessions. */
  readonly #steps = new Map<SessionId, { taskId: string; step: Step }>();

  /** What is said, and what each lead is doing, is told among the changes of the records. */
  constructor(ctx: Context, { records, atWork, namesIn }: Parts) {
    this.#ctx = ctx;
    this.#records = records;
    this.#atWork = atWork;
    this.#namesIn = namesIn;
    ctx.on("session/event", (session, event) => this.#hear(session, event));
    ctx.on("agent/assistant-stream", ({ agent, frame }: { agent: Agent; frame: AssistantStreamFrame }) => {
      const work = this.#working.get(agent.session.id);
      if (work !== undefined) this.#grow(work, frame);
    });
    ctx.on("agent/status", ({ agent, status }: { agent: Agent; status: AgentStatus }) => this.#turn(agent, status));
    ctx.on("subagent/end", ({ id }) => void this.#steps.delete(id));
  }

  /** What each lead at work is doing, for whoever starts to listen now. */
  now(): SyncFrame[] {
    const told: Payload[] = [];
    for (const { spaceId, saying, step } of this.#working.values()) {
      told.push(activity(spaceId, { case: "working", value: { step } }));
      if (saying !== "") told.push(activity(spaceId, { case: "saying", value: saying }));
    }
    for (const { taskId, step } of this.#steps.values()) told.push(onTask(taskId, step));
    return told.map((payload) => create(SyncFrameSchema, { payload }));
  }

  /**
   * Says something to the lead of a Space, for the person. While the lead works, it waits until that is done. `id` is
   * the message's: the same one again is the same message, and changes nothing.
   */
  async say({ id: spaceId }: Space, id: string, text: string): Promise<void> {
    const sessions: SessionController = this.#ctx.sessionController;
    await sessions.prompt(
      {
        requestId: id as SessionRequestId,
        sessionId: await this.#session(spaceId),
        mode: "queue",
        content: [{ type: "text", text }],
      },
      new AbortController().signal,
    );
  }

  /**
   * At most `most` messages in the order they were said: the latest, or the latest before the place `before`. And the
   * place to go on from, when something was said earlier.
   */
  async read(space: Space, most: number, before?: number): Promise<{ messages: Message[]; earlier?: number }> {
    const query: SessionQueryEngine = this.#ctx.sessionQuery;
    const session = await this.#session(space.id);
    using log = await query.observeSession(session, { projectionMode: "none" });
    const cards = this.#cardsOf(space.id);
    const messages: Message[] = [];
    let end = Math.min(before ?? log.data.seq, log.data.seq);
    while (end > 0) {
      const start = Math.max(0, end - STRETCH);
      // eslint-disable-next-line no-await-in-loop -- most of a long log is never read
      const events = await log.data.readEvents(start as SessionLogOffset, end as SessionLogOffset);
      // eslint-disable-next-line no-await-in-loop -- as above
      const told = await Promise.all(events.map((event) => this.#told(space, session, log.data, event)));
      for (const [at, message] of [...told.entries()].toReversed()) {
        // A task shows after what it began with.
        const own = [...(message === undefined ? [] : [message]), ...(cards.get(placeIn(session, start + at)) ?? [])];
        if (messages.length > 0 && messages.length + own.length > most) {
          return { messages: messages.toReversed(), earlier: start + at + 1 };
        }
        messages.push(...own.toReversed());
      }
      end = start;
    }
    return { messages: messages.toReversed() };
  }

  /** What the lead of a Space did, in the same way as `read`, but the latest first. */
  async steps({ id: spaceId }: Space, most: number, before?: number): Promise<{ steps: Step[]; earlier?: number }> {
    const query: SessionQueryEngine = this.#ctx.sessionQuery;
    const session = await this.#session(spaceId);
    using log = await query.observeSession(session, { projectionMode: "none" });
    return await stepsIn(log.data, session, this.#namesIn(spaceId), most, before);
  }

  /** The messages that stand for a Space's tasks, by the places of the log that they began at. */
  #cardsOf(spaceId: string): Map<string, Message[]> {
    const cards = new Map<string, Message[]>();
    for (const task of this.#records.tasks()) {
      const { messageId } = detailsOf(task);
      if (task.contextId !== spaceId || messageId === "") continue;
      const place = messageId.slice(0, -cardAt("", task.id).length);
      cards.set(place, [...(cards.get(place) ?? []), cardOf(task, messageId)]);
    }
    return cards;
  }

  /** What this event tells the person, if it does. */
  async #told(space: Space, session: SessionId, log: Log, event: SessionEvent): Promise<Message | undefined> {
    const id = placeIn(session, event.seq);
    if (event.type === "deliverables/presented") return handedOver(space, id, event.time, this.#records.tasks());
    const parts = await answeredIn(session, log, event);
    if (parts.length > 0) return settled(space, id, event.time, parts);
    const message = said(space, event);
    // What the SuperAgent hands to a Bot is a task, and shows as one.
    if (message !== undefined || space.id === DEFAULT_SPACE) return message;
    const call =
      event.type === "tool/result" ? await callBefore(log, event.seq, event.data.message.toolCallId) : undefined;
    return handoffIn(space, event, call);
  }

  #session(spaceId: string): Promise<SessionId> {
    // A Space that a Bot leads has the id of its one session.
    return spaceId === DEFAULT_SPACE ? defaultSession(this.#ctx) : Promise.resolve(spaceId as SessionId);
  }

  #spaceOf(session: Session): string | undefined {
    const presets: AgentPresetRegistry = this.#ctx.agentPresets;
    return spaceOf(presets, session)?.id;
  }

  #hear(session: Session, event: SessionEvent): void {
    const work = this.#working.get(session.id);
    if (event.type === "turn/end" && work !== undefined) {
      work.failure = whyItFailed(event.data.reason) ?? "";
      return;
    }
    if (event.type === "tool/call") {
      void this.#begun(session, event, work);
      return;
    }
    const space = this.#records.space(this.#spaceOf(session) ?? "");
    if (space === undefined) return;
    const message = said(space, event);
    if (message !== undefined) {
      if (event.type === "assistant/message" && work !== undefined) work.saying = "";
      this.#records.tell(message);
    } else if (IN_CONTEXT.has(event.type)) {
      this.#told(space, session.id, session, event)
        .then((now) => {
          if (now === undefined) return;
          this.#records.tell(now);
          this.#atWork.leadOf(session)?.note(now);
        })
        .catch((error: unknown) => this.#ctx.logger.error("Something in a Space can't be told", error));
    }
  }

  /** An agent has begun to use a tool. Of a Space's members that isn't told. */
  async #begun(session: Session, event: SessionEvent, work: Work | undefined): Promise<void> {
    const task = this.#atWork.handedTo(session.id);
    const spaceId = task === undefined ? work?.spaceId : DEFAULT_SPACE;
    if (spaceId === undefined) return;
    const step = await stepIn(session, session.id, this.#namesIn(spaceId), event);
    if (step === undefined) return;
    if (task !== undefined) {
      this.#steps.set(session.id, { taskId: task.id, step });
      this.#tell(onTask(task.id, step));
    } else if (work !== undefined) {
      work.step = step;
      this.#tell(activity(spaceId, { case: "working", value: { step } }));
    }
  }

  #grow(work: Work, frame: AssistantStreamFrame): void {
    if (frame.type === "chunk" && frame.chunk.type === "text-delta" && frame.chunk.text !== "") {
      work.saying += frame.chunk.text;
      delete work.step;
      this.#tell(activity(work.spaceId, { case: "saying", value: frame.chunk.text }));
    } else if (frame.type === "end" && work.saying !== "") {
      // It came to no message: the model broke off, and dsh asks it again or gives up.
      work.saying = "";
      this.#tell(activity(work.spaceId, { case: "working", value: {} }));
    }
  }

  #turn({ session }: Agent, status: AgentStatus): void {
    if (status === "running") {
      const spaceId = this.#spaceOf(session);
      if (spaceId === undefined) return;
      this.#working.set(session.id, { spaceId, saying: "", failure: "" });
      this.#tell(activity(spaceId, { case: "working", value: {} }));
      return;
    }
    const work = this.#working.get(session.id);
    if (work === undefined) return;
    this.#working.delete(session.id);
    this.#tell(activity(work.spaceId, { case: "idle", value: { failure: work.failure } }));
  }

  #tell(payload: Payload): void {
    this.#records.changes.emit("change", create(SyncFrameSchema, { payload }));
  }
}

function activity(spaceId: string, now: MessageInitShape<typeof ActivitySchema>["now"]): Payload {
  return { case: "activity", value: { spaceId, now } };
}

/** What the Bot that does a task has begun. */
function onTask(taskId: string, step: Step): Payload {
  return { case: "activity", value: { spaceId: DEFAULT_SPACE, taskId, now: { case: "working", value: { step } } } };
}
