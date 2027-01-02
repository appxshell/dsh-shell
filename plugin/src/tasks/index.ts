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
import { Decision_Kind, type Spending, type TaskDetails, TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { timestampNow } from "@bufbuild/protobuf/wkt";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";
import type { TurnEndReason } from "@deepseek-ai/dsh-session/types";
import type { SubagentRunEndInfo } from "@deepseek-ai/dsh-subagent";

import { decisionIn, waitingIn } from "../decisions/parts.ts";
import type { BotId } from "../roster/bots.ts";
import { plus } from "../spending/index.ts";

/** Where a task's metadata holds its `TaskDetails`. */
const DETAILS = "dsh.task";

/** What upstream's reasons to stop come to. The others, of which plugins can add more, all mean that it failed. */
export const END_STATES: Partial<Record<string, TaskState>> = {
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
  /** The message that stands for it on its Space's timeline. */
  messageId: string;
}

/** The task of work that has just started. */
export function open({ id = randomUUID(), spaceId, bot, title, messageId }: Work): Task {
  const startedAt = timestampNow();
  const details = create(TaskDetailsSchema, { title, botId: bot ?? "", messageId, startedAt });
  return create(TaskSchema, {
    id,
    contextId: spaceId,
    status: { state: TaskState.WORKING, timestamp: timestampNow() },
    metadata: { [DETAILS]: toJson(TaskDetailsSchema, details) },
  });
}

export function detailsOf({ metadata }: Task): TaskDetails {
  return fromJson(TaskDetailsSchema, metadata?.[DETAILS] ?? {}, { ignoreUnknownFields: true });
}

/** The same task with what was just said or done in it, maybe going on from `earlier` tasks. */
export function told(task: Task, messages: Message[], earlier: string[] = []): Task {
  if (messages.length === 0) return task;
  const own = messages.map((one) => ({ ...one, taskId: task.id, referenceTaskIds: earlier }));
  return { ...task, history: [...task.history, ...own] };
}

/** The same task with what was just spent on it. */
export function withSpent(task: Task, spent: Spending): Task {
  const before = detailsOf(task);
  const details = { ...before, spent: plus(before.spent, spent) };
  return { ...task, metadata: { ...task.metadata, [DETAILS]: toJson(TaskDetailsSchema, details) } };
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
  return stop(withResult(task, textOf(lastAssistantMessage)), stopReason, detail);
}

/** The same task with what it came to in words, when there are any. */
export function withResult(task: Task, text: string): Task {
  if (text.trim() === "") return task;
  return produced(task, create(ArtifactSchema, { artifactId: randomUUID(), parts: [textPart(text)] }));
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

/** A text with at most this many characters. By character as people see them, so that none is cut in half. */
export function cut(text: string, most: number): string {
  const characters = [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);
  return characters.length > most ? `${characters.slice(0, most - 1).join("")}…` : text;
}

export function textPart(value: string): Part {
  return create(PartSchema, { content: { case: "text", value } });
}

function message({ id: taskId, contextId }: Task, role: Role, parts: Part[]): Message {
  return create(MessageSchema, { messageId: randomUUID(), contextId, taskId, role, parts });
}
