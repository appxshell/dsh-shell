// A decision: a question that a lead has for the person, or an action it needs their leave for. Each is a part of the
// status message of the task that waits for it, and each answer a part of a message to that task.

import { type Part, PartSchema, type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import { type Answer, AnswerSchema, type Decision, Decision_Kind, DecisionSchema } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { ApprovalRequestEvent } from "@deepseek-ai/dsh-user-approval/types";
import type { AskUserQuestionRequestEvent } from "@deepseek-ai/dsh-user-questions/types";

/** Where a part's metadata holds its `Decision`. */
const DECISION = "dsh.decision";
/** Where a part's metadata holds its `Answer`. */
const ANSWER = "dsh.answer";

/** An app, or a later plugin that wrote the task, can know more than this one. */
const LENIENT = { ignoreUnknownFields: true };

/** What a request is known by outside dsh, where a call's id is the model's and differs only within the session. */
export function requestIn(sessionId: string, callId: string): string {
  return `${sessionId}/${callId}`;
}

/** The session that a request was made in, and the call that made it. */
export function origin(requestId: string): { sessionId: string; callId: string } {
  const slash = requestId.indexOf("/");
  return { sessionId: requestId.slice(0, slash), callId: requestId.slice(slash + 1) };
}

/** The questions of one request. Their ids in dsh are the model's, and differ only within the request. */
export function questions(requestId: string, asked: AskUserQuestionRequestEvent["questions"]): Part[] {
  return asked.map(({ id, question, options = [], multiSelect: multiple = false }) =>
    decision(question, {
      id: `${requestId}/${id}`,
      requestId,
      kind: Decision_Kind.QUESTION,
      options: options.map(({ label, description = "" }) => ({ label, description })),
      multiple,
    }),
  );
}

/** What dsh knows a question by. */
export function idInDsh({ id, requestId }: Decision): string {
  return id.slice(requestId.length + 1);
}

/** `toolInput` is what the tool would be run with, as JSON. */
export function approval(
  requestId: string,
  { toolName: tool, reason = "" }: Pick<ApprovalRequestEvent, "toolName" | "reason">,
  toolInput: string,
): Part {
  return decision(reason, { id: requestId, requestId, kind: Decision_Kind.APPROVAL, tool, toolInput });
}

function decision(text: string, details: MessageInitShape<typeof DecisionSchema>): Part {
  return create(PartSchema, {
    content: { case: "text", value: text },
    metadata: { [DECISION]: toJson(DecisionSchema, create(DecisionSchema, details)) },
  });
}

/** The parts of what a task waits for. */
export function waitingIn({ status }: Task): Part[] {
  return status?.state === TaskState.INPUT_REQUIRED ? (status.message?.parts ?? []) : [];
}

/** The session in which a task's lead asked what the task waits for. */
export function askedIn(task: Task): string | undefined {
  const [first] = waitingIn(task);
  return first && origin(decisionIn(first).requestId).sessionId;
}

export function decisionIn({ metadata }: Part): Decision {
  return fromJson(DecisionSchema, metadata?.[DECISION] ?? {}, LENIENT);
}

/** The answer in a part, when it is one. Throws when it is none that can be read. */
export function answerIn({ metadata }: Part): Answer | undefined {
  const answer = metadata?.[ANSWER];
  return answer === undefined ? undefined : fromJson(AnswerSchema, answer, LENIENT);
}
