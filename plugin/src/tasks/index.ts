// A task: a piece of work in a Space, in A2A's terms.

import { randomUUID } from "node:crypto";

import {
  type Artifact,
  ArtifactSchema,
  type Message,
  MessageSchema,
  type Part,
  PartSchema,
  Role,
  type Task,
  TaskSchema,
  TaskState,
  TaskStatusSchema,
} from "@appxshell/dsh-protocol/a2a";
import { TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { create, toJson } from "@bufbuild/protobuf";
import { timestampNow } from "@bufbuild/protobuf/wkt";
import type { SubagentResult } from "@deepseek-ai/dsh-subagent";

import type { BotId } from "../roster/bots.ts";

/** Where a task's metadata holds its `TaskDetails`. */
const DETAILS = "dsh.task";

/** Says so inside dsh, from the agent's part of the plugin to the one that keeps the records. */
export const HANDED_WORK = "dsh-shell/handed-work";

declare module "@deepseek-ai/cordis" {
  interface Events {
    /** Work that was handed to a Bot has started or come to an end. */
    [HANDED_WORK](task: Task): void;
  }
}

/** What upstream's reasons to stop come to. The others, of which plugins can add more, all mean that it failed. */
const END_STATES: Partial<Record<string, TaskState>> = {
  completed: TaskState.COMPLETED,
  aborted: TaskState.CANCELED,
  refusal: TaskState.REJECTED,
};

const ENDED = new Set([TaskState.COMPLETED, TaskState.FAILED, TaskState.CANCELED, TaskState.REJECTED]);

export interface Work {
  spaceId: string;
  /** Who does it. The SuperAgent itself when there is none. */
  bot?: BotId;
  /** In words the person understands. */
  title: string;
  /** What was asked for. */
  instructions: string;
}

/** The task of work that has just started. */
export function open({ spaceId, bot, title, instructions }: Work): Task {
  const task = create(TaskSchema, {
    id: randomUUID(),
    contextId: spaceId,
    status: { state: TaskState.WORKING, timestamp: timestampNow() },
    metadata: { [DETAILS]: toJson(TaskDetailsSchema, create(TaskDetailsSchema, { title, botId: bot ?? "" })) },
  });
  return { ...task, history: [message(task, Role.USER, [textPart(instructions)])] };
}

/** The same task while it waits for the person, and what for. */
export function waiting(task: Task, questions: Part[]): Task {
  const status = { state: TaskState.INPUT_REQUIRED, message: message(task, Role.AGENT, questions) };
  return { ...task, status: create(TaskStatusSchema, { ...status, timestamp: timestampNow() }) };
}

/** The same task once the person has answered. */
export function working(task: Task): Task {
  return { ...task, status: create(TaskStatusSchema, { state: TaskState.WORKING, timestamp: timestampNow() }) };
}

/** The same task with one more artifact. */
export function produced(task: Task, artifact: Artifact): Task {
  return { ...task, artifacts: [...task.artifacts, artifact] };
}

/** The same task once its Bot has stopped, for whatever reason. */
export function end(task: Task, { output, stopReason, diagnostic }: SubagentResult): Task {
  const text = output.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
  const artifact = create(ArtifactSchema, { artifactId: randomUUID(), parts: [textPart(text)] });
  return stop({ ...task, artifacts: text.trim() === "" ? [] : [artifact] }, stopReason, diagnostic);
}

/** The same task once nobody works on it any more. `reason` is upstream's word for why, `detail` its account of it. */
export function stop(task: Task, reason: string, detail = reason): Task {
  const state = END_STATES[reason] ?? TaskState.FAILED;
  const status = create(TaskStatusSchema, { state, timestamp: timestampNow() });
  if (state !== TaskState.COMPLETED) status.message = message(task, Role.AGENT, [textPart(detail)]);
  return { ...task, status };
}

/** The same task when dsh stopped in the middle of it. Nobody goes on with it after that. */
export function interrupted(task: Task): Task {
  return stop(task, "interrupted", "dsh stopped before it was finished");
}

export function hasEnded({ status }: Task): boolean {
  return status !== undefined && ENDED.has(status.state);
}

export function textPart(value: string): Part {
  return create(PartSchema, { content: { case: "text", value } });
}

function message({ id: taskId, contextId }: Task, role: Role, parts: Part[]): Message {
  return create(MessageSchema, { messageId: randomUUID(), contextId, taskId, role, parts });
}
