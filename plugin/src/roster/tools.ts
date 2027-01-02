// What a lead needs of the roster: upstream's tool that puts a Bot to work, with the Bots that there are just now, and for
// the SuperAgent one that drafts a new Bot with the person. It is part of the plugin for leading, which is a file of its own,
// so it reaches the roster through a service.

import type { Component, Context, Fiber } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { defineTool, type ToolsService } from "@deepseek-ai/dsh-tools";

import { noteOf } from "./drafted.ts";
import type { Roster } from "./roster.ts";

/** The name of the service that `Roster` is. */
export const SERVICE = "dshShellRoster";

declare module "@deepseek-ai/cordis" {
  interface Context {
    [SERVICE]: Roster;
  }
}

/** What a Bot of the person's comes to. */
export interface Draft {
  name: string;
  /** Its field in one line, which leads pick by. */
  covers: string;
  /** Work it is good at, in the words of a person who asks for it. */
  examples: string[];
  /** How it works. */
  instructions: string;
}

/** What a preset's instructions have in double braces where a Bot of the person's is to read who it is. */
export const WHO = "dsh_shell_bot";

const DRAFT_BOT = "draft_bot";

/** Makes the Bots known to who leads on this preset. `self` is the Bot whose preset it is, none for the SuperAgent's. */
export async function offerBots(ctx: Context, self: string | undefined, leads: (agent: Agent) => boolean) {
  const roster = ctx[SERVICE];
  const prompt: SystemPrompt = ctx.systemPrompt;
  prompt.context({
    name: "dsh-shell:bots",
    order: 0,
    // Or it is dropped with everything that isn't our own instructions. It is sent again when it has changed.
    required: true,
    interpolate: false,
    text: ({ agent }) => (agent !== undefined && leads(agent) ? roster.introducedTo(self) : ""),
  });
  // Read anew before each turn, so that what the person changes counts at once.
  if (self === undefined) offerDrafts(ctx, roster);
  else prompt.variable(WHO, () => roster.instructionsOf(self));

  const members = ctx.loader.unwrapExports(
    await ctx.loader.import("@deepseek-ai/dsh-tool-subagent"),
  ) as Component.Object<object>;
  let mounted: { presets: string; tool: Fiber } | undefined;
  /** Upstream's tool takes only what it was mounted with. */
  const mount = async () => {
    const allowedAgentPresets = roster.presetsFor(self);
    const presets = allowedAgentPresets.join(" ");
    if (presets === mounted?.presets) return;
    await mounted?.tool.dispose();
    // Without a preset of its own, whoever it starts would be the same Bot again.
    const config = { provider: "spawn", agentPreset: allowedAgentPresets[0], allowedAgentPresets };
    const tool = ctx.use(members, config);
    mounted = { presets, tool };
    await tool.settle();
  };
  let last = mount();
  ctx.effect(() => {
    const again = () => {
      last = last
        .then(mount)
        .catch((error: unknown) => ctx.logger.error("The Bots can't be given to who leads here", error));
    };
    roster.changes.on("change", again);
    return () => roster.changes.off("change", again);
  }, "dsh-shell: Bots");
  await last;
}

function offerDrafts(ctx: Context, roster: Roster): void {
  const tools: ToolsService = ctx.tools;
  tools.register(
    defineTool({
      name: DRAFT_BOT,
      host: "independent",
      description:
        "Draft a new Bot for the person. They see the draft in the conversation, can change all of it, and save it. Until " +
        "then there is no such Bot.",
      parameters: {
        name: {
          type: "string",
          required: true,
          description: "What it is called, after its role, in the person's language. 40 characters at most.",
        },
        covers: {
          type: "string",
          required: true,
          description: "Its field in one line, by which work is given to it. 200 characters at most.",
        },
        examples: {
          type: "array",
          items: { type: "string" },
          required: true,
          description: "Two or three things that the person could ask it for, in their words.",
        },
        instructions: {
          type: "string",
          required: true,
          description:
            "How it goes about its work, as the person wants it: what to look at, in which order, in which form the " +
            "result comes, what to leave alone. Only what it has to know in every piece of work.",
        },
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            botId: { type: "string", required: true },
            name: { type: "string", required: true },
            covers: { type: "string", required: true },
            examples: { type: "array", items: { type: "string" }, required: true },
            instructions: { type: "string", required: true },
          },
        },
        render: () => [{ type: "text", text: "The person sees the draft now, and saves it or not." }],
        presentationMeta: (_, draft) => noteOf(draft),
      },
      execute: (given) =>
        Promise.try(() => {
          const { botId, name, covers, examples, instructions } = roster.draft(given);
          return { botId, name, covers, examples, instructions };
        }),
    }),
  );
}
