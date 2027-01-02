// What the person does to a task themselves: stop it, or talk to whoever does it. Everything else about a task they say to
// the lead of its Space.

import { once } from "node:events";

import type { Task } from "@appxshell/dsh-protocol/a2a";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent, AgentRegistry } from "@deepseek-ai/dsh-agent";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { SessionRequestId } from "@deepseek-ai/dsh-api-session-controller/types";
import type { SessionId } from "@deepseek-ai/dsh-session";
import type { SubagentRuntime } from "@deepseek-ai/dsh-subagent";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

import { askedIn } from "../decisions/parts.ts";
import type { Records } from "../records/index.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { defaultSession, inject as MAKES } from "../spaces/sessions.ts";
import type { AtWork } from "./follow.ts";
import { sessionOf } from "./handed-work.ts";
import { hasEnded, stop } from "./index.ts";

/** The services of dsh that `Control` uses. */
export const inject = [...MAKES, "agents", "subagents"];

/** How long whoever stops a task waits for it to end. A tool that is running can take a while to give up. */
const STOPS_WITHIN = 10_000;

/** Upstream's word for who stops an agent. It tells the agent's lead, too. */
const BY_THE_PERSON = { kind: "user" } as const;

export class Control {
  readonly #ctx: Context;
  readonly #records: Records;
  readonly #atWork: AtWork;
  /**
   * The ids of what has been said to Bots. Upstream counts the same one twice, and an app sends it again when no answer
   * came.
   */
  readonly #said = new Set<string>();

  constructor(ctx: Context, records: Records, atWork: AtWork) {
    this.#ctx = ctx;
    this.#records = records;
    this.#atWork = atWork;
  }

  /** Stops everyone who works on a task, and returns it once it has ended. What was made so far stays. */
  async stop(task: Task): Promise<Task> {
    const agents: AgentRegistry = this.#ctx.agents;
    if (hasEnded(task)) throw new RemoteError("TaskNotCancelableError", "The task has ended already", {});
    const bot = sessionOf(task);
    const isUnderWay = bot === undefined ? await this.#stopLead(task) : this.#atWork.handedTo(bot)?.id === task.id;
    if (!isUnderWay) this.#records.saveTask(stop(task, "aborted"));
    // All that waits for the Bot is about this task, so none of it is kept.
    if (bot !== undefined) agents.get(bot as SessionId)?.cancel(BY_THE_PERSON);
    return this.#ended(task);
  }

  /**
   * Says something about a task, for the person, to whoever does it. It reaches them at their next step. After the end,
   * the Bot that did it takes up work again, which is another task.
   */
  async say(task: Task, id: string, text: string): Promise<void> {
    const content = [{ type: "text", text } as const];
    const requestId = id as SessionRequestId;
    const signal = new AbortController().signal;
    const bot = sessionOf(task);
    if (bot === undefined) {
      const sessions: SessionController = this.#ctx.sessionController;
      const lead = await this.#leadOf(task);
      this.#atWork.leadOf(lead.session)?.address(id);
      await sessions.prompt({ requestId, sessionId: lead.id, mode: "steer", content }, signal);
      return;
    }
    if (this.#said.has(id) || task.history.some(({ messageId }) => messageId === id)) return;
    this.#said.add(id);
    const subagents: SubagentRuntime = this.#ctx.subagents;
    const delivery = hasEnded(task) ? "queue" : "steer";
    try {
      // Upstream takes up a Bot's work again only while its lead is there.
      if (hasEnded(task)) await this.#leadOf(task);
      await subagents.prompt({ requestId, childSessionId: bot as SessionId, delivery, content }, signal);
    } catch (error) {
      this.#said.delete(id);
      throw error;
    }
  }

  /** Whether the lead was still at this task. */
  async #stopLead(task: Task): Promise<boolean> {
    const agents: AgentRegistry = this.#ctx.agents;
    const lead = await this.#leadOf(task);
    const work = this.#atWork.leadOf(lead.session);
    if (work?.stop(task) !== true) return false;
    // What the person said since then can be about something else. The lead takes it up after the stop.
    lead.cancel(BY_THE_PERSON, { keepInbox: true });
    lead.wake();
    for (const member of this.#atWork.membersOf(lead.id)) agents.get(member as SessionId)?.cancel(BY_THE_PERSON);
    work.settle();
    return true;
  }

  async #leadOf(task: Task): Promise<Agent> {
    const sessions: SessionController = this.#ctx.sessionController;
    const session = task.contextId === DEFAULT_SPACE ? await defaultSession(this.#ctx) : task.contextId;
    // What waits for the person knows in which of the default Space's sessions that is.
    const found = await sessions.resolveAgent((askedIn(task) ?? session) as SessionId);
    if ("error" in found) throw found.error;
    return found.agent;
  }

  async #ended({ id }: Task): Promise<Task> {
    const signal = AbortSignal.timeout(STOPS_WITHIN);
    for (;;) {
      const now = this.#records.task(id);
      if (now === undefined) throw new RemoteError("TaskNotFoundError", `There is no task "${id}"`, {});
      if (hasEnded(now) || signal.aborted) return now;
      // eslint-disable-next-line no-await-in-loop -- one change after the other
      await once(this.#records.changes, "change", { signal }).catch(() => undefined);
    }
  }
}
