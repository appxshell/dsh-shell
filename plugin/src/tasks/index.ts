// A task: a piece of work that one agent hands to another, in A2A's terms. What a session's log holds of one is its
// proto JSON.

import { randomUUID } from "node:crypto";

import {
  ArtifactSchema,
  MessageSchema,
  Role,
  type Task,
  TaskSchema,
  TaskState,
  TaskStatusSchema,
} from "@appxshell/dsh-protocol/a2a";
import { TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type JsonObject, toJson } from "@bufbuild/protobuf";
import { timestampNow } from "@bufbuild/protobuf/wkt";
import type { SubagentResult } from "@deepseek-ai/dsh-subagent";

import type { BotId } from "../roster/bots.ts";

/** The room every task is in so far. A person has one conversation, whichever session it runs on. */
const CONVERSATION = "conversation";
/** Where a task's metadata holds its `TaskDetails`. */
const DETAILS = "dsh.task";

/** What upstream's reasons to stop come to. The others, of which plugins can add more, all mean that it failed. */
const END_STATES: Partial<Record<SubagentResult["stopReason"], TaskState>> = {
  completed: TaskState.COMPLETED,
  aborted: TaskState.CANCELED,
  refusal: TaskState.REJECTED,
};

export interface Work {
  bot: BotId;
  /** In words the person understands. */
  title: string;
  instructions: string;
}

/** The task of a Bot that has just started. */
export function open({ bot, title, instructions }: Work): Task {
  const id = randomUUID();
  const details = create(TaskDetailsSchema, { title, botId: bot });
  return create(TaskSchema, {
    id,
    contextId: CONVERSATION,
    status: { state: TaskState.WORKING, timestamp: timestampNow() },
    history: [message(id, Role.USER, instructions)],
    metadata: { [DETAILS]: toJson(TaskDetailsSchema, details) },
  });
}

/** The same task once its Bot has stopped, for whatever reason. */
export function end(task: Task, { output, stopReason, diagnostic }: SubagentResult): Task {
  const state = END_STATES[stopReason] ?? TaskState.FAILED;
  const status = create(TaskStatusSchema, { state, timestamp: timestampNow() });
  if (state !== TaskState.COMPLETED) {
    status.message = create(MessageSchema, message(task.id, Role.AGENT, diagnostic ?? stopReason));
  }
  const text = output.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
  const artifact = create(ArtifactSchema, { artifactId: randomUUID(), parts: [textPart(text)] });
  return { ...task, status, artifacts: text.trim() === "" ? [] : [artifact] };
}

export function json(task: Task): JsonObject {
  return toJson(TaskSchema, task) as JsonObject;
}

function message(taskId: string, role: Role, text: string) {
  return { messageId: randomUUID(), contextId: CONVERSATION, taskId, role, parts: [textPart(text)] };
}

function textPart(value: string) {
  return { content: { case: "text" as const, value } };
}
