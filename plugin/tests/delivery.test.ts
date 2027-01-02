// How many messages between Spaces one word of the person's can set off, and what counts as one. What the leads hear is
// walked in `tests/delivery.rs`.

import { expect, test } from "bun:test";

import { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";

import { Delivery, MOST } from "../src/delivery/index.ts";
import type { Records } from "../src/records/index.ts";

/** A dsh with two Spaces that Bots lead, in which everything that is sent goes on the other's log. */
function twoSpaces() {
  const logs = new Map<string, unknown[]>([
    ["shop", []],
    ["party", []],
    ["default", []],
  ]);
  const agent = (id: string) => {
    const log = logs.get(id)!;
    const session = {
      id,
      header: {},
      get seq() {
        return log.length;
      },
      readEvents: (from: number, to: number) => Promise.resolve(log.slice(from, to)),
    };
    const followup = (data: object) => log.push({ type: "user/message", surfaceOp: "append", seq: log.length, data });
    return { id, session, followup } as unknown as Agent;
  };
  const context = new Context();
  context.provide("agentPresets", {
    presetForSession: ({ id }: { id: string }) => (id === "default" ? "dsh-shell-superagent" : "dsh-shell-bot-general"),
  });
  context.provide("sessionController", { resolveAgent: (id: string) => Promise.resolve({ agent: agent(id) }) });
  context.provide("workspaceRegistry", { archivedSessionIds: [] });
  const records = { space: (id: string) => (logs.has(id) ? { id, title: id } : undefined) } as unknown as Records;
  const delivery = new Delivery(context, records);
  /** Each answers the other, until it is refused. */
  const talk = async () => {
    for (let sent = 0; ; sent += 1) {
      const [from, to] = sent % 2 === 0 ? ["shop", "party"] : ["party", "shop"];
      try {
        // eslint-disable-next-line no-await-in-loop -- each answers what came before
        await delivery.send(agent(from), to, "And you?");
      } catch {
        return sent;
      }
    }
  };
  const log = (event: object) => logs.get("shop")!.push({ seq: logs.get("shop")!.length, ...event });
  return { talk, log, delivery, agent };
}

test("two Spaces stop after so many messages, and go on once the person has said something", async () => {
  const { talk, log } = twoSpaces();
  log({ type: "user/message", data: { id: "w1", source: { kind: "user" } } });
  expect(await talk()).toBe(MOST);
  expect(await talk()).toBe(0);
  log({ type: "user/message", data: { id: "w2", source: { kind: "user" } } });
  expect(await talk()).toBe(MOST);
});

test("what the person answers while the lead waits is a word of theirs, and what a tool says isn't", async () => {
  const { talk, log } = twoSpaces();
  expect(await talk()).toBe(MOST);
  const content = [{ type: "text", text: JSON.stringify({ answers: [{ id: "go", selected: ["Yes"] }] }) }];
  const asking = JSON.stringify({ questions: [{ id: "go", question: "Should they go on?" }] });
  log({ type: "tool/call", data: { callId: "c1", name: "web_fetch", arguments: "{}" } });
  log({ type: "tool/result", data: { message: { id: "r1", toolCallId: "c1", content } } });
  expect(await talk()).toBe(0);
  log({ type: "tool/call", data: { callId: "c2", name: "ask_user_question", arguments: asking } });
  log({ type: "tool/result", data: { message: { id: "r2", toolCallId: "c2", content } } });
  expect(await talk()).toBe(MOST);
});

test("a Space writes only to another that is there", async () => {
  const { delivery, agent } = twoSpaces();
  await expect(delivery.send(agent("shop"), "shop", "Hello")).rejects.toThrow("That is this Space");
  await expect(delivery.send(agent("shop"), "gone", "Hello")).rejects.toThrow('There is no Space "gone"');
  await expect(delivery.send(agent("shop"), "party", " ")).rejects.toThrow("says nothing");
});
