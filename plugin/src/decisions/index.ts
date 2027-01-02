// Puts what a lead asks to the person, and their reply to the lead. dsh asks everyone who can reply, its own interface
// among them, and takes the first. A question that got no answer in time stays: the answer then reaches the lead as a
// message.

import { randomUUID } from "node:crypto";

import type { Part, Task } from "@appxshell/dsh-protocol/a2a";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { SessionRequestId } from "@deepseek-ai/dsh-api-session-controller/types";
import type { ToolCallId } from "@deepseek-ai/dsh-llm";
import type { Session, SessionId, SessionLogOffset } from "@deepseek-ai/dsh-session";
import type { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import type { ApprovalOutcome, ApprovalRequestEvent } from "@deepseek-ai/dsh-user-approval/types";
import type { UserQuestionService } from "@deepseek-ai/dsh-user-questions";
import type { AskUserQuestionAnswer, AskUserQuestionRequestEvent } from "@deepseek-ai/dsh-user-questions/types";

import type { LeadWork } from "../tasks/lead-work.ts";
import { notWaiting, type Reply, replyIn } from "./answers.ts";
import { approval, origin, questions, requestIn } from "./parts.ts";

/** The services of dsh that `Decisions` uses. */
export const inject = ["sessionController", "sessionProjections", "userQuestions"];

/** How many of a log's last events have the call in them that an approval is about. */
const LATELY = 200;

export class Decisions {
  readonly #ctx: Context;
  readonly #leadOf: (session: Session) => LeadWork | undefined;
  /** How to reply to what dsh waits for now, by the requests' ids. */
  readonly #open = new Map<string, (reply: Reply) => void>();
  #stopping = false;

  /** `leadOf` gives the work of the lead whose session it is, when it is a lead's. */
  constructor(ctx: Context, leadOf: (session: Session) => LeadWork | undefined) {
    this.#ctx = ctx;
    this.#leadOf = leadOf;
    // First in line: whoever replies doesn't pass the request on.
    const first = { prepend: true };
    ctx.on("user-questions/request", (request, next) => this.#question(request, next), first);
    ctx.on("approval/request", (request, next) => this.#approval(request, next), first);
    ctx.on("session/event", (session, event) => {
      if (event.type !== "user/message") return;
      // An answer that came late has reached the lead: as dsh's own, wherever it was given, or as our message.
      const { source } = event.data;
      if (source.kind === "user-question-reply") {
        this.#leadOf(session)?.answered(requestIn(session.id, source.callId));
      } else if ("rpcId" in source) {
        this.#leadOf(session)?.answered(source.rpcId);
      }
    });
    ctx.effect(() => () => (this.#stopping = true), "dsh-shell: decisions");
  }

  /** Replies to what a task waits for, with the parts of a message. Refuses what nobody waits for any more. */
  async reply(task: Task, parts: Part[]): Promise<void> {
    const reply = replyIn(task, parts);
    const open = this.#open.get(reply.requestId);
    if (open !== undefined) {
      // Whoever comes second is too late.
      this.#open.delete(reply.requestId);
      open(reply);
    } else if (reply.to === "questions") {
      await this.#late(reply);
    } else {
      throw notWaiting();
    }
  }

  #question(
    request: AskUserQuestionRequestEvent,
    next: () => Promise<AskUserQuestionAnswer>,
  ): Promise<AskUserQuestionAnswer> {
    const { agent, questions: asked, signal, wait } = request;
    return this.#ask(agent, wait?.callId, (requestId) => questions(requestId, asked), next, signal);
  }

  async #approval(request: ApprovalRequestEvent, next: () => Promise<ApprovalOutcome>): Promise<ApprovalOutcome> {
    const { agent, callId } = request;
    const input = callId === undefined ? "" : await inputOf(agent.session, callId);
    return this.#ask(agent, undefined, (requestId) => [approval(requestId, request, input)], next);
  }

  /**
   * Shows the person what an agent asks, when it is a lead, and returns the first answer, from here or from whoever is
   * `next`. Once there is none to wait for it goes away, unless the lead has only stopped waiting.
   */
  async #ask<Outcome extends Reply["outcome"]>(
    agent: Agent | undefined,
    callId: string = randomUUID(),
    partsOf: (requestId: string) => Part[],
    next: () => Promise<Outcome>,
    signal?: AbortSignal,
  ): Promise<Outcome> {
    const lead = agent && this.#leadOf(agent.session);
    if (agent === undefined || lead === undefined) return next();
    const requestId = requestIn(agent.session.id, callId);
    lead.ask(partsOf(requestId));
    // What is asked is what `replyIn` reads the reply by.
    const here = new Promise<Outcome>((resolve) =>
      this.#open.set(requestId, ({ outcome }) => resolve(outcome as Outcome)),
    );
    try {
      // `next` fails once the reply came from here. The race takes care of that.
      const outcome = await Promise.race([here, next()]);
      lead.answered(requestId);
      return outcome;
    } catch (error) {
      // While dsh stops, every request fails. What can still be answered is seen to at the next start.
      if (!this.#stopping && !isTimeout(error) && !isTimeout(signal?.reason)) lead.answered(requestId);
      throw error;
    } finally {
      this.#open.delete(requestId);
    }
  }

  /** Answers questions that their lead has stopped waiting for. */
  async #late({ requestId, outcome, inWords }: Extract<Reply, { to: "questions" }>): Promise<void> {
    const sessions: SessionController = this.#ctx.sessionController;
    const projections: SessionProjectionRegistry = this.#ctx.sessionProjections;
    const service: UserQuestionService = this.#ctx.userQuestions;
    const { sessionId, callId } = origin(requestId);
    const found = await sessions.resolveAgent(sessionId as SessionId);
    if ("error" in found) throw found.error;
    const { agent } = found;
    try {
      if (service.answer(agent, callId as ToolCallId, outcome)) return;
    } catch (error) {
      // Another answer is on its way to the lead.
      if (codeOf(error) === "REPLY_QUEUED") throw notWaiting();
      throw error;
    }
    const { userQuestions } = projections.getProjections(agent.session, ["userQuestions"]).values;
    const known = [...(userQuestions?.active ?? []), ...(userQuestions?.settled ?? [])];
    if (known.some((asked) => asked.callId === callId)) throw notWaiting();
    // dsh drops a question when it stops while the lead waits. The person is still asked, so they tell the lead themselves.
    if (inWords === "") {
      this.#leadOf(agent.session)?.answered(requestId);
      return;
    }
    await sessions.prompt(
      {
        requestId: requestId as SessionRequestId,
        sessionId: agent.session.id,
        mode: "queue",
        content: [{ type: "text", text: inWords }],
      },
      new AbortController().signal,
    );
  }
}

/** What a tool was called with, as the model wrote it. */
async function inputOf(session: Session, callId: ToolCallId): Promise<string> {
  const events = await session.readEvents(Math.max(0, session.seq - LATELY) as SessionLogOffset);
  const call = events.findLast((event) => event.type === "tool/call" && event.data.callId === callId);
  return call?.type === "tool/call" ? call.data.arguments : "";
}

function isTimeout(error: unknown): boolean {
  return codeOf(error) === "ASK_TIMED_OUT";
}

/** Dsh's errors have a code, also those that come back from its interface in a browser. */
function codeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}
