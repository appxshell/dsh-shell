// What the leads of two Spaces say to each other. Upstream's messages stay within one Space, and its tool for writing to
// any session knows no Spaces and has no end to a conversation between two agents.

import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { Session, SessionEvent, SessionId } from "@deepseek-ai/dsh-session";
import type { WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { answeredIn, backFrom } from "../decisions/answered.ts";
import type { Records } from "../records/index.ts";
import { dueIn } from "../schedules/due.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { defaultSession, inject as MAKES, spaceOf } from "../spaces/sessions.ts";
import { textOf } from "../tasks/index.ts";
import { type Cause, messageFrom, messageStopped, type Sender, SOURCE } from "./messages.ts";
import { type Sent, sentIn } from "./sent.ts";

/** The services of dsh that `Delivery` uses. */
export const inject = MAKES;

/**
 * How many messages between Spaces can come of one thing that the person says, whichever Spaces they are between. Each
 * sets a lead to work, and two that answer each other would never stop by themselves.
 */
export const MOST = 12;

export class Delivery {
  readonly #ctx: Context;
  readonly #records: Records;
  /** How many there were, by what the person said. What a start of dsh forgets is in the messages themselves. */
  readonly #sent = new Map<string, number>();

  constructor(ctx: Context, records: Records) {
    this.#ctx = ctx;
    this.#records = records;
  }

  /** The Spaces that the lead whose session it is can write to, by their titles. None for an agent that leads none. */
  others(session: Session): { id: string; title: string }[] {
    const own = this.#spaceOf(session)?.id;
    if (own === undefined) return [];
    return this.#records.spaces().filter(({ id, archived }) => id !== own && id !== DEFAULT_SPACE && !archived);
  }

  /**
   * Puts a message to the lead of another Space, for this lead. Throws what it is told when that can't be. `words` are
   * the person's, which the SuperAgent passes on with it.
   */
  async send({ session }: Agent, to: string, text: string, words?: string): Promise<Sent> {
    const from = this.#spaceOf(session);
    if (from === undefined) throw new Error("Only who leads a Space can write to another");
    if (to === from.id) throw new Error("That is this Space");
    if (text.trim() === "") throw new Error("The message says nothing");
    if (words !== undefined && (from.id !== DEFAULT_SPACE || !(await hasSaid(session, words)))) {
      throw new Error(
        "The person hasn't said that here lately. Give their words exactly as they wrote them, or leave them out and " +
          "write the message as your own",
      );
    }
    if (to === DEFAULT_SPACE && !(await waitsForAnswer(session))) {
      throw new Error(
        "Nobody writes to the person's own Space. Their SuperAgent looks in here by itself, and can be answered once " +
          "after it has written",
      );
    }
    const agent = await this.#leadOf(to);
    const { word, messages } = await causeOf(session);
    // From here on without a pause, so that what two Spaces send at once is counted one by one.
    const before = Math.max(messages, this.#sent.get(word) ?? 0);
    this.#sent.set(word, before + 1);
    const cause = { word, messages: before + 1 };
    if (before >= MOST) {
      if (before === MOST && from.id !== DEFAULT_SPACE) this.#tellStopped(from, to, text, cause);
      throw new Error(
        from.id === DEFAULT_SPACE
          ? "The Spaces have written to each other often enough. Ask the person whether they should go on"
          : "The Spaces have written to each other often enough. The SuperAgent asks the person whether they should go " +
              "on, so end your turn, and write again only when you are told to",
      );
    }
    const message = messageFrom(from, text, cause, words);
    // Like what the person says, it waits until the lead is done with what it is at.
    agent.followup(message);
    return { id: message.id, to, text, ...(words !== undefined && { words }) };
  }

  #tellStopped(from: Sender, to: string, text: string, cause: Cause): void {
    const title = to === DEFAULT_SPACE ? undefined : this.#records.space(to)?.title;
    this.#leadOf(DEFAULT_SPACE)
      .then((superAgent) => superAgent.followup(messageStopped(from, title, text, cause)))
      .catch((error: unknown) =>
        this.#ctx.logger.error("The SuperAgent can't be told that Spaces were stopped", error),
      );
  }

  /** The agent that leads a Space, whose session is opened when it isn't. */
  async #leadOf(id: string): Promise<Agent> {
    const sessions: SessionController = this.#ctx.sessionController;
    const workspaces: WorkspaceRegistry = this.#ctx.workspaceRegistry;
    if (this.#records.space(id) === undefined) throw new Error(`There is no Space "${id}"`);
    const session = id === DEFAULT_SPACE ? await defaultSession(this.#ctx) : (id as SessionId);
    if (workspaces.archivedSessionIds.includes(session)) throw new Error("The person has put that Space away");
    const found = await sessions.resolveAgent(session);
    if ("error" in found) throw new Error("That Space can't be reached", { cause: found.error });
    return found.agent;
  }

  #spaceOf(session: Session): Sender | undefined {
    const presets: AgentPresetRegistry = this.#ctx.agentPresets;
    const space = spaceOf(presets, session);
    if (space === undefined) return undefined;
    return { id: space.id, title: this.#records.space(space.id)?.title ?? "", bot: space.lead ?? "" };
  }
}

/** Whether the SuperAgent has written to this Space and got no answer yet. */
async function waitsForAnswer(session: Session): Promise<boolean> {
  for await (const event of backFrom(session, session.seq)) {
    if (event.type === "tool/result" && sentIn(event.data.meta)?.to === DEFAULT_SPACE) return false;
    if (relayIn(event)?.from === DEFAULT_SPACE) return true;
  }
  return false;
}

/** How far back the person's words count, in things that they said. What they want is said again after that. */
const LATELY = 10;

/** Whether the person typed this in one of the last things they said. An agent may break the lines elsewhere. */
async function hasSaid(session: Session, words: string): Promise<boolean> {
  const wanted = inOneLine(words);
  if (wanted === "") return false;
  let heard = 0;
  for await (const event of backFrom(session, session.seq)) {
    if (event.type !== "user/message" || event.data.source.kind !== "user") continue;
    if (inOneLine(textOf(event.data.content)).includes(wanted)) return true;
    heard += 1;
    if (heard === LATELY) return false;
  }
  return false;
}

const inOneLine = (text: string) => text.trim().replaceAll(/\s+/g, " ");

/** What made this lead write: the last thing that the person said here, or that another Space did. */
async function causeOf(session: Session): Promise<Cause> {
  for await (const event of backFrom(session, session.seq)) {
    const cause = relayIn(event)?.cause;
    if (cause !== undefined) return cause;
    if (event.type === "user/message" && isPersons(event.data)) {
      return { word: event.data.id, messages: 0 };
    }
    // What they answer while the lead waits is logged as what came of its question.
    const answered = event.type === "tool/result" && (await answeredIn(session.id, session, event));
    if (answered && answered.length > 0) return { word: event.data.message.id, messages: 0 };
  }
  return { word: session.id, messages: 0 };
}

/** What they say themselves, and what they have told a Space to do on time. */
const isPersons = (message: UserMessage) =>
  ["user", "user-question-reply"].includes(message.source.kind) || dueIn(message) !== undefined;

function relayIn(event: SessionEvent) {
  if (event.type !== "user/message") return undefined;
  const { source } = event.data;
  return source.kind === SOURCE ? source : undefined;
}
