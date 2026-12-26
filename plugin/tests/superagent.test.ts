// What a real dsh with a scripted model can't be brought to; the way through is walked in
// `server/tests/server/superagent.rs`.

import { expect, test } from "bun:test";

import { Context } from "@deepseek-ai/cordis";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { SubagentActivationSpec, SubagentResult } from "@deepseek-ai/dsh-subagent";
import type { ToolDefinition, ToolRunContext } from "@deepseek-ai/dsh-tools";

import * as DispatchBot from "../src/agent-tools/dispatch-bot.ts";

const WORK = { bot: "researcher", title: "Weather on Friday", instructions: "Will it rain in Tokyo on Friday?" };

/** A SuperAgent with `dispatch_bot`, in a dsh where every Bot comes to `result`. */
async function superAgent(result: Promise<SubagentResult>) {
  const tools: ToolDefinition[] = [];
  const started: SubagentActivationSpec[] = [];
  const heard: UserMessage[] = [];
  const agent = { id: "session-1", steer: (message: UserMessage) => heard.push(message) };
  const live = new Map<string, unknown>([[agent.id, agent]]);

  const context = new Context();
  const warnings: unknown[] = [];
  context.logger.exporter({ export: (message) => warnings.push(message.args[0]) });
  context.provide("agents", live);
  context.provide("subagents", {
    startActivation: (spec: SubagentActivationSpec) => (started.push(spec), Promise.resolve({ result })),
  });
  context.provide("tools", { register: (tool: ToolDefinition) => tools.push(tool) });
  await context.plugin(DispatchBot);

  const exec = { agent, signal: new AbortController().signal } as unknown as ToolRunContext;
  const dispatch = (args: unknown) => tools[0]?.execute(args, exec);
  return { dispatch, started, heard, live, warnings };
}

test.each([
  ["completed", "TASK_STATE_COMPLETED", 'Researcher finished "Weather on Friday".'],
  ["aborted", "TASK_STATE_CANCELED", 'Researcher was stopped before finishing "Weather on Friday".'],
  ["refusal", "TASK_STATE_REJECTED", 'Researcher turned down "Weather on Friday".'],
  ["max-tokens", "TASK_STATE_FAILED", `Researcher couldn't finish "Weather on Friday".`],
] as const)("a Bot that ends as %s ends its task as %s", async (stopReason, state, account) => {
  const output = [{ type: "text" as const, text: "Rain from noon." }];
  const { dispatch, heard } = await superAgent(Promise.resolve({ output, stopReason }));
  const opened = await dispatch(WORK);
  await Bun.sleep(0);

  expect(opened).toMatchObject({ contextId: "default" });
  expect(heard).toHaveLength(1);
  expect(heard[0]?.source).toMatchObject({
    summary: account,
    task: { ...(opened as object), status: { state }, artifacts: [{ parts: [{ text: "Rain from noon." }] }] },
  });
  const [said] = heard[0]?.content ?? [];
  const text = said?.type === "text" ? said.text : "";
  expect(text).toStartWith(`From DSH Shell, not from the person: ${account}`);
  expect(text).toEndWith("Rain from noon.");
});

test("a result that dsh loses is told as a failure", async () => {
  const { dispatch, heard } = await superAgent(Promise.reject(new Error("no session")));
  await dispatch(WORK);
  await Bun.sleep(0);
  expect(heard[0]?.source).toMatchObject({ task: { status: { state: "TASK_STATE_FAILED" } } });
});

test("a SuperAgent that is gone, or has come back as another, hears nothing", async () => {
  const { dispatch, heard, live, warnings } = await superAgent(
    Promise.resolve({ output: [], stopReason: "completed" }),
  );
  live.set("session-1", {});
  await dispatch(WORK);
  await Bun.sleep(0);
  expect(heard).toEqual([]);
  expect(warnings).toEqual(['The SuperAgent that asked for "Weather on Friday" is gone, and its result with it']);
});

test("only a Bot of the roster gets work", async () => {
  const { dispatch, started } = await superAgent(Promise.resolve({ output: [], stopReason: "completed" }));
  await expect(dispatch({ ...WORK, bot: "standard" })).rejects.toThrow("bot");
  expect(started).toEqual([]);
});
