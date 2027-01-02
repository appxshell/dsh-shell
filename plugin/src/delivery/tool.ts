// `send_to_space`, for who leads a Space. It is part of the plugin for leading, which is a file of its own, so it reaches
// what delivers through a service.

import type { Context } from "@deepseek-ai/cordis";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { defineTool, ToolContextUnavailableError } from "@deepseek-ai/dsh-tools";

import type { Delivery } from "./index.ts";
import { noteOf } from "./sent.ts";

export const SEND_TO_SPACE = "send_to_space";

/** The name of the service that `Delivery` is. */
export const SERVICE = "dshShellDelivery";

declare module "@deepseek-ai/cordis" {
  interface Context {
    [SERVICE]: Delivery;
  }
}

/**
 * Gives every agent of this preset the tool, and tells each what Spaces it can write to. Members are to be denied it.
 * `forPerson` lets it pass on what the person said, which is for their SuperAgent alone.
 */
export function offerDelivery(ctx: Context, forPerson: boolean): void {
  ctx.inject([SERVICE, "systemPrompt", "tools"], (inner) => {
    const delivery = inner[SERVICE];
    const prompt: SystemPrompt = inner.systemPrompt;
    inner.tools.register(
      defineTool({
        name: SEND_TO_SPACE,
        host: "independent",
        description:
          "Write to the lead of another of the person's Spaces. It starts on it at once, or after what it is at. This " +
          "doesn't wait: an answer comes later, as a message.",
        parameters: {
          space: { type: "string", required: true, description: "The id of the Space." },
          message: {
            type: "string",
            required: true,
            description:
              "All that the other lead has to know, and what you need from it. It doesn't see this Space. The person " +
              "can read it.",
          },
          ...(forPerson && {
            persons_words: {
              type: "string" as const,
              description:
                "What the person told you for that Space, word for word, so that it counts there as theirs. Leave out " +
                "what isn't for that Space, and all of it when you write for yourself.",
            },
          }),
        },
        output: {
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              id: { type: "string", required: true },
              to: { type: "string", required: true },
              text: { type: "string", required: true },
              words: { type: "string" },
            },
          },
          render: () => [{ type: "text", text: "Delivered." }],
          presentationMeta: (_, sent) => noteOf(sent),
        },
        async execute({ space, message, persons_words: words }, { agent }) {
          if (agent === undefined)
            throw new ToolContextUnavailableError(`${SEND_TO_SPACE} needs the agent that calls it`);
          return delivery.send(agent, space, message, words);
        },
      }),
    );
    // Required, or it is dropped with everything that isn't our own instructions.
    prompt.context({
      name: "dsh-shell:spaces",
      order: 0,
      required: true,
      interpolate: false,
      text: ({ agent }) => {
        const others = agent === undefined ? [] : delivery.others(agent.session);
        if (others.length === 0) return "";
        const list = others.map(
          ({ id, title }) => `- ${title === "" ? "Without a title" : JSON.stringify(title)}: ${id}`,
        );
        return `The person's other Spaces, by title and id:\n${list.join("\n")}`;
      },
    });
  });
}
