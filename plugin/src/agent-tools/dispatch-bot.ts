// `dispatch_bot`: how the SuperAgent hands work to a Bot. The Bot works in a session of its own under the
// SuperAgent's, which goes on talking with the person; when the Bot stops, the SuperAgent gets the result as a message.
//
// Only the SuperAgent's preset has this plugin, as a file of its own, because dsh loads a preset's plugins by address.

import { type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { boundContextSummary, createUserMessage } from "@deepseek-ai/dsh-llm";
import type { SubagentResult } from "@deepseek-ai/dsh-subagent";
import { defineTool, ToolContextUnavailableError } from "@deepseek-ai/dsh-tools";

import { type BotId, BOTS, presetOf } from "../roster/bots.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { end, HANDED_WORK, open } from "../tasks/index.ts";

export const name = "dsh-shell:dispatch-bot";
export const inject = ["agents", "subagents", "tools"];

interface Work {
  bot: BotId;
  /** In words the person understands. */
  title: string;
  instructions: string;
}

/** The SuperAgent's instructions tell it what this means. */
const FROM_US = "From DSH Shell, not from the person:";

/** Marks the message with a result among those the SuperAgent gets. */
const SOURCE = "dsh-shell-task";

declare module "@deepseek-ai/dsh-llm/types" {
  interface MessageSourceMap {
    [SOURCE]: {
      readonly kind: typeof SOURCE;
      /** Upstream's word for an account of something that just happened. */
      readonly form: "notice";
      readonly summary: string;
    };
  }
}

const OUTCOMES: Partial<Record<TaskState, string>> = {
  [TaskState.COMPLETED]: "finished",
  [TaskState.CANCELED]: "was stopped before finishing",
  [TaskState.REJECTED]: "turned down",
};

const ROSTER = Object.keys(BOTS) as BotId[];

export function apply(ctx: Context): void {
  ctx.tools.register(
    defineTool({
      name: "dispatch_bot",
      host: "independent",
      description:
        "Hand a piece of work to a Bot. It starts at once and works on its own; its result reaches you later as a message.",
      parameters: {
        bot: {
          type: "string",
          required: true,
          enum: ROSTER,
          description: `Who does it.\n${ROSTER.map(introduce).join("\n")}`,
        },
        title: {
          type: "string",
          required: true,
          description:
            'What the work is, in a few words the person understands and in their language, such as "Visa rules for Tokyo".',
        },
        instructions: {
          type: "string",
          required: true,
          description:
            "The whole request. The Bot doesn't see this conversation: include every fact, wish and limit it needs, and the language to answer in.",
        },
      },
      output: {
        schema: { type: "string" },
        render: (_, account) => [{ type: "text", text: account }],
      },
      isConcurrencySafe: () => true,
      async execute({ bot, title, instructions }, { agent, signal }) {
        if (agent === undefined) throw new ToolContextUnavailableError("dispatch_bot needs the agent that calls it");
        await dispatch(ctx, agent, { bot, title, instructions }, signal);
        return `${BOTS[bot].name} has started on "${title}".`;
      },
    }),
  );
}

function introduce(id: BotId): string {
  const { name: called, covers, examples } = BOTS[id];
  return `- ${id}: ${called}. ${covers}. For example: ${examples.join(" ")}`;
}

/** Starts the Bot. `signal` can stop that only until it has started: the work outlives the turn that asked for it. */
async function dispatch(ctx: Context, superAgent: Agent, work: Work, signal: AbortSignal): Promise<void> {
  const { result } = await ctx.subagents.startActivation({
    provider: "spawn",
    agentPreset: presetOf(work.bot),
    label: work.title,
    prompt: [{ type: "text", text: work.instructions }],
    parent: superAgent,
    signal,
    // Upstream's own notice would speak of a "background subagent" and carry no task.
    delivery: "caller",
  });
  const task = open({ spaceId: DEFAULT_SPACE, ...work });
  ctx.emit(HANDED_WORK, task);
  void result
    .catch((error: unknown): SubagentResult => {
      ctx.logger.warn(`The result of "${work.title}" is lost`, error);
      return { output: [], stopReason: "error", diagnostic: "Its result was lost." };
    })
    .then((outcome) => {
      const ended = end(task, outcome);
      ctx.emit(HANDED_WORK, ended);
      bringBack(ctx, superAgent, work, ended);
    })
    .catch((error: unknown) => ctx.logger.error(`The SuperAgent didn't get the result of "${work.title}"`, error));
}

function bringBack(ctx: Context, superAgent: Agent, { bot, title }: Work, task: Task): void {
  if (ctx.agents.get(superAgent.id) !== superAgent) {
    ctx.logger.warn(`The SuperAgent that asked for "${title}" is gone, and its result with it`);
    return;
  }
  const { state = TaskState.FAILED, message } = task.status ?? {};
  const account = `${BOTS[bot].name} ${OUTCOMES[state] ?? "couldn't finish"} "${title}".`;
  const parts = [...(message?.parts ?? []), ...task.artifacts.flatMap((artifact) => artifact.parts)];
  const texts = parts.flatMap(({ content }) => (content.case === "text" ? [content.value] : []));
  // Starts a turn, or joins the one that runs at its next step.
  superAgent.steer(
    createUserMessage({
      content: [{ type: "text", text: [`${FROM_US} ${account}`, ...texts].join("\n\n") }],
      source: { kind: SOURCE, form: "notice", summary: boundContextSummary(account) },
    }),
  );
}
