// `remember` and `forget`, for every agent of ours, and what each has remembered so far. They are part of the plugin for
// leading, which is a file of its own, so they reach the memories through a service.

import type { Context } from "@deepseek-ai/cordis";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { defineTool, ToolContextUnavailableError } from "@deepseek-ai/dsh-tools";

import type { Memories } from "./index.ts";

/** The name of the service that `Memories` is. */
export const SERVICE = "dshShellMemory";

declare module "@deepseek-ai/cordis" {
  interface Context {
    [SERVICE]: Memories;
  }
}

/** Which of the memories that an agent keeps. */
export type Where = "own" | "space";

export interface Thought {
  where: Where;
  text: string;
  /** It is about what people keep to themselves, and the person hasn't asked for it to be remembered. */
  isPrivate: boolean;
  /** The id of the entry that it takes the place of. */
  replaces?: string;
}

/** An entry is a thought and not a document. */
export const LONGEST_ENTRY = 500;

const WHERE = {
  type: "string",
  required: true,
  enum: ["own", "space"],
  description:
    'Whose memory: "own" is yours, which you have wherever you work; "space" is the notes of this Space, which only the ' +
    "Bot that leads it keeps.",
} as const;

const NOTHING = {
  schema: { type: "object", additionalProperties: false, properties: {} },
  render: () => [{ type: "text" as const, text: "Done." }],
} as const;

export function offerMemory(ctx: Context): void {
  ctx.inject([SERVICE, "systemPrompt", "tools"], (inner) => {
    const memories = inner[SERVICE];
    const prompt: SystemPrompt = inner.systemPrompt;
    inner.tools.register(
      defineTool({
        name: "remember",
        host: "independent",
        description:
          "Keep something for later conversations, or change what you have kept. The person can read, correct and delete it.",
        parameters: {
          text: {
            type: "string",
            required: true,
            description:
              `One fact in one sentence that makes sense on its own, in the person's language, ${LONGEST_ENTRY} ` +
              "characters at most.",
          },
          where: WHERE,
          private: {
            type: "string",
            required: true,
            enum: ["no", "yes", "asked"],
            description:
              '"yes" when it is about somebody\'s health, money, beliefs or intimate life; "asked" when it is and the ' +
              "person has told you themselves to remember it.",
          },
          replaces: {
            type: "string",
            description:
              "The id of the entry that this takes the place of, when it is no longer right or can say both.",
          },
        },
        output: NOTHING,
        execute: ({ text, where, private: about, replaces }, { agent }) =>
          Promise.try(() => {
            memories.remember(sessionOf(agent), { where, text, isPrivate: about === "yes", replaces });
            return {};
          }),
      }),
    );
    inner.tools.register(
      defineTool({
        name: "forget",
        host: "independent",
        description:
          "Delete entries of a memory: what the person wants forgotten, and what isn't true or needed any more.",
        parameters: {
          ids: { type: "array", items: { type: "string" }, required: true, description: "The ids of the entries." },
          where: WHERE,
        },
        output: NOTHING,
        execute: ({ ids, where }, { agent }) =>
          Promise.try(() => {
            memories.forget(sessionOf(agent), where, ids);
            return {};
          }),
      }),
    );
    // Required, or it is dropped with everything that isn't our own instructions. It is sent again when it has changed.
    prompt.context({
      name: "dsh-shell:memory",
      order: 0,
      required: true,
      interpolate: false,
      text: ({ agent }) => (agent === undefined ? "" : memories.toldTo(agent.session)),
    });
  });
}

function sessionOf(agent: { session: Session } | undefined): Session {
  if (agent === undefined) throw new ToolContextUnavailableError("A memory needs the agent that keeps it");
  return agent.session;
}
