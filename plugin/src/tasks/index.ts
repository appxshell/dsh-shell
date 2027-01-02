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
import { Decision_Kind, TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { create, toJson } from "@bufbuild/protobuf";
import { timestampNow } from "@bufbuild/protobuf/wkt";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";
import type { SubagentRunEndInfo } from "@deepseek-ai/dsh-subagent";

import { decisionIn, waitingIn } from "../decisions/parts.ts";
import type { BotId } from "../roster/bots.ts";

/** Where a task's metadata holds its `TaskDetails`. */
const DETAILS = "dsh.task";

/** What upstream's reasons to stop come to. The others, of which plugins can add more, all mean that it failed. */
const END_STATES: Partial<Record<string, TaskState>> = {
  completed: TaskState.COMPLETED,
  aborted: TaskState.CANCELED,
  refusal: TaskState.REJECTED,
};

const ENDED = new Set([TaskState.COMPLETED, TaskState.FAILED, TaskState.CANCELED, TaskState.REJECTED]);

export interface Work {
  /** A new one when there is none. */
  id?: string;
  spaceId: string;
  /** Who does it. The SuperAgent itself when there is none. */
  bot?: BotId;
  /** In words the person understands. */
  title: string;
}

/** The task of work that has just started. */
export function open({ id = randomUUID(), spaceId, bot, title }: Work): Task {
  return create(TaskSchema, {
    id,
    contextId: spaceId,
    status: { state: TaskState.WORKING, timestamp: timestampNow() },
    metadata: { [DETAILS]: toJson(TaskDetailsSchema, create(TaskDetailsSchema, { title, botId: bot ?? "" })) },
  });
}

/** The same task once more was asked for in it, maybe going on from `earlier` tasks. */
export function told(task: Task, text: string, earlier: string[] = []): Task {
  const asked = { ...message(task, Role.USER, [textPart(text)]), referenceTaskIds: earlier };
  return { ...task, history: [...task.history, asked] };
}

/** The same task while it waits for the person, and what for. */
export function waiting(task: Task, decisions: Part[]): Task {
  const status = { state: TaskState.INPUT_REQUIRED, message: message(task, Role.AGENT, decisions) };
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

/** The same task once its Bot has stopped, for whatever reason. `detail` is the account of it, when there is one. */
export function end(task: Task, { stopReason, lastAssistantMessage = [] }: SubagentRunEndInfo, detail?: string): Task {
  const text = textOf(lastAssistantMessage);
  const artifact = create(ArtifactSchema, { artifactId: randomUUID(), parts: [textPart(text)] });
  return stop({ ...task, artifacts: text.trim() === "" ? [] : [artifact] }, stopReason, detail);
}

/** What the model or dsh said when it broke off a turn. */
export function whyItFailed(turn: TurnEndReason): string | undefined {
  return turn.kind === "error" ? turn.error.message : undefined;
}

/** The same task once nobody works on it any more. `reason` is upstream's word for why, `detail` its account of it. */
export function stop(task: Task, reason: string, detail = reason): Task {
  const state = END_STATES[reason] ?? TaskState.FAILED;
  const status = create(TaskStatusSchema, { state, timestamp: timestampNow() });
  if (state !== TaskState.COMPLETED) status.message = message(task, Role.AGENT, [textPart(detail)]);
  return { ...task, status };
}

/**
 * The same task once dsh has started again. Nobody goes on with what was under way, but a question can still be
 * answered, and that gets its lead back to work.
 */
export function restarted(task: Task): Task {
  const decisions = waitingIn(task);
  const left = decisions.filter((part) => decisionIn(part).kind === Decision_Kind.QUESTION);
  if (left.length === 0) return interrupted(task);
  return left.length < decisions.length ? waiting(task, left) : task;
}

/** The same task when dsh stopped in the middle of it. */
export function interrupted(task: Task): Task {
  return stop(task, "interrupted", "dsh stopped before it was finished");
}

export function hasEnded({ status }: Task): boolean {
  return status !== undefined && ENDED.has(status.state);
}

/** The words among the blocks that upstream makes a message of. */
export function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
}

export function textPart(value: string): Part {
  return create(PartSchema, { content: { case: "text", value } });
}

function message({ id: taskId, contextId }: Task, role: Role, parts: Part[]): Message {
  return create(MessageSchema, { messageId: randomUUID(), contextId, taskId, role, parts });
}
