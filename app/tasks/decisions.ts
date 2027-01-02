// What a task waits for the person to decide, and how they reply.

import { type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import {
  type Answer,
  Answer_Verdict as Verdict,
  AnswerSchema,
  type Decision,
  Decision_Kind,
  DecisionSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";

import { LENIENT } from "../connection/follow";
import { type Connection, HostError } from "../connection/index";

export { Verdict };

export interface Asked extends Decision {
  /** The question, or why the action is needed. */
  text: string;
}

/** What a lead asked at once. It takes one reply to all of it. */
export interface Request {
  id: string;
  task: Task;
  decisions: Asked[];
}

/** An answer to one decision. */
export type Given = Partial<Pick<Answer, "selected" | "verdict">> & { decisionId: string; words?: string };

export const isApproval = ({ decisions: [first] }: Request) => first?.kind === Decision_Kind.APPROVAL;

/** What the task waits for, the longest asked first. */
export function requestsOf(task: Task): Request[] {
  if (task.status?.state !== TaskState.INPUT_REQUIRED) return [];
  const requests = new Map<string, Request>();
  for (const { content, metadata } of task.status.message?.parts ?? []) {
    const decision = fromJson(DecisionSchema, metadata?.["dsh.decision"] ?? {}, LENIENT);
    const text = content.case === "text" ? content.value : "";
    const request = requests.get(decision.requestId) ?? { id: decision.requestId, task, decisions: [] };
    request.decisions.push({ ...decision, text });
    requests.set(request.id, request);
  }
  return [...requests.values()];
}

/** Replies to a request. One that somebody has replied to elsewhere meanwhile is done just the same. */
export async function reply(host: Connection, { task }: Request, given: Given[]): Promise<void> {
  const parts = given.map(({ words = "", ...answer }): JsonValue => ({
    text: words,
    metadata: { "dsh.answer": toJson(AnswerSchema, create(AnswerSchema, answer)) },
  }));
  const message = {
    messageId: crypto.randomUUID(),
    contextId: task.contextId,
    taskId: task.id,
    role: "ROLE_USER",
    parts,
  };
  try {
    await host.call("SendMessage", { message });
  } catch (error) {
    if (!(error instanceof HostError) || error.name !== "dshNotWaitingError") throw error;
  }
}

/** What a tool would be run with, a line for each thing: agents write it as JSON, which few people read. */
export function inLines(toolInput: string): string {
  try {
    const input = JSON.parse(toolInput) as JsonValue;
    if (typeof input !== "object" || input === null || Array.isArray(input)) return toolInput;
    return Object.entries(input)
      .map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join("\n");
  } catch {
    return toolInput;
  }
}
