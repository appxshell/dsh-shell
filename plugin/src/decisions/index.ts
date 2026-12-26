// A decision: a question that a lead has for the person, or an action it needs their leave for. Each is a part of the
// status message of the task that waits for it.

import { type Part, PartSchema } from "@appxshell/dsh-protocol/a2a";
import { Decision_Kind, DecisionSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import type { ApprovalRequestEvent } from "@deepseek-ai/dsh-user-approval/types";
import type { AskUserQuestionRequestEvent } from "@deepseek-ai/dsh-user-questions/types";

/** Where a part's metadata holds its `Decision`. */
const DECISION = "dsh.decision";

export function questions(asked: AskUserQuestionRequestEvent["questions"]): Part[] {
  return asked.map(({ question, options = [], multiSelect: multiple = false }) =>
    decision(question, {
      kind: Decision_Kind.QUESTION,
      options: options.map(({ label, description = "" }) => ({ label, description })),
      multiple,
    }),
  );
}

export function approval({ toolName, reason = "" }: Pick<ApprovalRequestEvent, "toolName" | "reason">): Part {
  return decision(reason, { kind: Decision_Kind.APPROVAL, tool: toolName });
}

function decision(text: string, details: MessageInitShape<typeof DecisionSchema>): Part {
  return create(PartSchema, {
    content: { case: "text", value: text },
    metadata: { [DECISION]: toJson(DecisionSchema, create(DecisionSchema, details)) },
  });
}
