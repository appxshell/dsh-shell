// What the models cost the person: for each task, and for each day. dsh's logs say what every answer of a model used. The
// bill is DeepSeek's, and what is here an estimate.

import { type Spending, SpendingSchema } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import { lastAssistantStreamChunk, type TokenUsage } from "@deepseek-ai/dsh-llm";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import type { Domain, DomainFacility, DomainSpec } from "@deepseek-ai/dsh-storage-domain";
import * as z from "zod";

import { priceOf, type Used } from "./prices.ts";

/** The service of dsh that `Spendings` uses. */
export const inject = ["storageDomain"];

const SPENDING = {
  name: "dsh_shell_spending",
  version: 1,
  layout: "per-record",
  tables: {
    /** `Spending` as proto JSON, by `dayOf`. */
    days: { valueSchema: z.json() },
  },
} as const satisfies DomainSpec;

/** Takes part in what it is told was spent on it. */
export interface Spender {
  spend: (spent: Spending) => void;
}

export class Spendings {
  readonly #domain: Domain<typeof SPENDING>;
  readonly #days = new Map<string, Spending>();

  private constructor(domain: Domain<typeof SPENDING>) {
    this.#domain = domain;
  }

  /** `taskOf` has the work that a session's agent is at, if it is a task. */
  static async open(ctx: Context, taskOf: (session: Session) => Spender | undefined): Promise<Spendings> {
    const storage: DomainFacility = ctx.storageDomain;
    const spendings = new Spendings(await storage.open(SPENDING));
    for (const [day, value] of spendings.#domain.table("days").entries()) {
      spendings.#days.set(day, fromJson(SpendingSchema, value, { ignoreUnknownFields: true }));
    }
    ctx.on("session/event", (session, event) => {
      const used = usedIn(session, event);
      if (used === undefined) return;
      const spent = spentOn(used);
      taskOf(session)?.spend(spent);
      const day = dayOf(used.at);
      const now = plus(spendings.#days.get(day), spent);
      spendings.#days.set(day, now);
      spendings.#domain
        .table("days")
        .put(day, toJson(SpendingSchema, now))
        .catch((error: unknown) => ctx.logger.error("What was spent can't be kept", error));
    });
    return spendings;
  }

  /** The days on which something was spent, the latest first. */
  days(): { day: string; spent: Spending }[] {
    const days = [...this.#days].map(([day, spent]) => ({ day, spent }));
    return days.toSorted((one, other) => other.day.localeCompare(one.day));
  }

  close(): Promise<void> {
    return this.#domain.close();
  }
}

export function plus(one: Spending | undefined, other: Spending): Spending {
  return create(SpendingSchema, {
    cny: (one?.cny ?? 0) + other.cny,
    usd: (one?.usd ?? 0) + other.usd,
    tokens: (one?.tokens ?? 0n) + other.tokens,
    incomplete: (one?.incomplete ?? false) || other.incomplete,
  });
}

/** What this event says that an answer used. One that broke off is charged for too. */
function usedIn(session: Session, event: SessionEvent): Used | undefined {
  const { provider, model } = session.requestHeader()?.config ?? {};
  const usage = usageIn(event);
  if (usage === undefined || provider === undefined || model === undefined) return undefined;
  return { provider, model, usage, at: event.time };
}

function usageIn(event: SessionEvent): TokenUsage | undefined {
  if (event.type !== "assistant/message" && event.type !== "assistant/attempt") return undefined;
  const settled = event.type === "assistant/message" ? event.data.usage : undefined;
  return settled ?? lastAssistantStreamChunk(event.data.stream, "usage")?.usage;
}

function spentOn(used: Used): Spending {
  const { inputTokens, cacheReadTokens = 0, cacheWriteTokens = 0, outputTokens } = used.usage;
  const tokens = BigInt(inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens);
  const price = priceOf(used);
  return create(SpendingSchema, { ...price, tokens, incomplete: price === undefined });
}

/** Where the computer is, such as "2027-01-02". */
export function dayOf(at: number): string {
  const time = new Date(at);
  const two = (number: number) => String(number).padStart(2, "0");
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
}
