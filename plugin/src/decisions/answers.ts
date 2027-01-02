// What the person says to a request, from the message that the app sends to what dsh takes.

import type { Part, Task } from "@appxshell/dsh-protocol/a2a";
import { type Answer, Answer_Verdict, type Decision, Decision_Kind } from "@appxshell/dsh-protocol/dsh";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import type { ApprovalOutcome } from "@deepseek-ai/dsh-user-approval/types";
import type { AskUserQuestionAnswer, AskUserQuestionAnswerItem } from "@deepseek-ai/dsh-user-questions/types";

import { answerIn, decisionIn, idInDsh, waitingIn } from "./parts.ts";

/** An answer to all that was asked at once, in dsh's terms: to an action, or to questions. */
export type Reply = { requestId: string } & (
  | { to: "approval"; outcome: ApprovalOutcome }
  /** `inWords` is the same as the person would write it. Empty when they skip every question. */
  | { to: "questions"; outcome: AskUserQuestionAnswer; inWords: string }
);

interface Given {
  answer: Answer;
  words: string;
}

/** Reads the reply to what a task waits for. Throws what the method refuses it with. */
export function replyIn(task: Task, parts: Part[]): Reply {
  const given = new Map(parts.map(read).map((one) => [one.answer.decisionId, one]));
  const waiting = waitingIn(task).map((part) => ({ decision: decisionIn(part), question: textOf(part) }));
  const [first] = given.keys();
  const requestId = waiting.find(({ decision }) => decision.id === first)?.decision.requestId;
  if (requestId === undefined) throw notWaiting();
  const asked = waiting.filter(({ decision }) => decision.requestId === requestId);
  if ([...given.keys()].some((id) => !asked.some(({ decision }) => decision.id === id))) {
    throw invalid("It answers what wasn't asked together");
  }

  if (asked.some(({ decision }) => decision.kind === Decision_Kind.APPROVAL)) {
    return { requestId, to: "approval", outcome: outcomeOf(given.get(requestId)?.answer.verdict) };
  }
  const items = asked.map(({ decision, question }) => ({ question, item: itemOf(decision, given.get(decision.id)) }));
  const inWords = items.flatMap(({ question, item: { selected, custom = "" } }) => {
    const answer = [...selected, custom].filter((words) => words !== "").join(", ");
    return answer === "" ? [] : [`${question}\n${answer}`];
  });
  return {
    requestId,
    to: "questions",
    outcome: { answers: items.map(({ item }) => item) },
    inWords: inWords.join("\n\n"),
  };
}

function read(part: Part): Given {
  const answer = answerIn(part);
  if (answer === undefined) {
    throw new RemoteError("UnsupportedOperationError", "A task only takes answers to what it waits for", {});
  }
  return { answer, words: textOf(part).trim() };
}

function textOf({ content }: Part): string {
  return content.case === "text" ? content.value : "";
}

function outcomeOf(verdict: Answer_Verdict | undefined): ApprovalOutcome {
  if (verdict === Answer_Verdict.ALLOWED) return "allowed-once";
  if (verdict === Answer_Verdict.REFUSED) return "rejected";
  throw invalid("It neither allows the action nor refuses it");
}

/** One with nothing in it says that the person skips the question. */
function itemOf(decision: Decision, given: Given | undefined): AskUserQuestionAnswerItem {
  const { selected = [] } = given?.answer ?? {};
  const words = given?.words ?? "";
  if (selected.some((label) => !decision.options.some((option) => option.label === label))) {
    throw invalid("It picks what wasn't offered");
  }
  if (!decision.multiple && selected.length + (words === "" ? 0 : 1) > 1) {
    throw invalid("The question takes one answer");
  }
  return { id: idInDsh(decision), selected, ...(words === "" ? {} : { custom: words }) };
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}

export function notWaiting(): RemoteError {
  return new RemoteError("dshNotWaitingError", "Nobody waits for that answer any more", {});
}
