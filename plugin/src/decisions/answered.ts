// What was asked and what the person answered, once that is settled. dsh logs the asking and the answer apart, whoever
// answered and wherever.

import type { Part } from "@appxshell/dsh-protocol/a2a";
import { Answer_Verdict as Verdict } from "@appxshell/dsh-protocol/dsh";
import type { ContentBlock, ToolCallId } from "@deepseek-ai/dsh-llm";
import type { Session, SessionEvent, SessionId, SessionLogOffset } from "@deepseek-ai/dsh-session";
import type { AskUserQuestionAnswer, AskUserQuestionItem } from "@deepseek-ai/dsh-user-questions/types";

import { textOf } from "../tasks/index.ts";
import { answerPart, approval, question, requestIn } from "./parts.ts";

/** A session's log, or a reader of it. */
export type Log = Pick<Session, "readEvents">;

/** How many events of a log are read at a time. */
export const STRETCH = 500;

/** Each thing that was asked, followed by its answer, when this event is the answer. Otherwise nothing. */
export async function answeredIn(session: SessionId, log: Log, event: SessionEvent): Promise<Part[]> {
  if (event.type === "approval/decided") {
    const { id, outcome } = event.data;
    // It was withdrawn, or nobody could be asked.
    if (outcome !== "allowed-once" && outcome !== "rejected") return [];
    const asked = await askedBefore(log, event.seq, id);
    if (asked === undefined) return [];
    const request = requestIn(session, asked.callId ?? id);
    const input = asked.callId === undefined ? "" : ((await callBefore(log, event.seq, asked.callId))?.arguments ?? "");
    const verdict = outcome === "rejected" ? Verdict.REFUSED : Verdict.ALLOWED;
    return [approval(request, asked, input), answerPart({ decisionId: request, verdict })];
  }
  const given = settled(event);
  const call = given && (await callBefore(log, event.seq, given.callId));
  if (given === undefined || call?.name !== "ask_user_question") return [];
  const request = requestIn(session, given.callId);
  const { questions: asked } = JSON.parse(call.arguments) as Asking;
  return asked.flatMap(({ id, question: text, options = [], multi_select: multiSelect = false }) => {
    const { selected = [], custom } = given.answers.find((one) => one.id === id) ?? {};
    const answer = answerPart({ decisionId: `${request}/${id}`, selected }, custom);
    return [question(request, { id, question: text, options, multiSelect }), answer];
  });
}

/** What the tool is called with, which isn't quite what the service then asks. */
interface Asking {
  questions: (Omit<AskUserQuestionItem, "multiSelect"> & { multi_select?: boolean })[];
}

/** The answers that came with this event, and the call that asked: in time as its result, or later as a message. */
function settled(event: SessionEvent): (AskUserQuestionAnswer & { callId: ToolCallId }) | undefined {
  if (event.type === "tool/result") {
    const { toolCallId: callId, content } = event.data.message;
    return answersIn(callId, content);
  }
  if (event.type !== "user/message" || event.data.source.kind !== "user-question-reply") return undefined;
  return answersIn(event.data.source.callId, event.data.content);
}

function answersIn(callId: ToolCallId, content: readonly ContentBlock[]) {
  const text = textOf(content);
  // Every tool's results pass here, and some are long.
  if (!text.startsWith("{") || !text.includes('"answers"')) return undefined;
  try {
    const { answers } = JSON.parse(text) as Partial<AskUserQuestionAnswer>;
    return Array.isArray(answers) ? { callId, answers } : undefined;
  } catch {
    return undefined;
  }
}

/** What the model called a tool with, by the id it gave the call. */
export async function callBefore(log: Log, end: number, callId: ToolCallId) {
  const call = await lastBefore(log, end, (one) => one.type === "tool/call" && one.data.callId === callId);
  return call?.type === "tool/call" ? call.data : undefined;
}

/** What the person was asked leave for under this id. */
export async function askedBefore(log: Log, end: number, id: string) {
  const asked = await lastBefore(log, end, (one) => one.type === "approval/asked" && one.data.id === id);
  return asked?.type === "approval/asked" ? asked.data : undefined;
}

async function lastBefore(log: Log, end: number, is: (event: SessionEvent) => boolean) {
  for await (const event of backFrom(log, end)) if (is(event)) return event;
  return undefined;
}

/** What is in a log before this place, the latest first. What is looked for is nearly always near the end. */
export async function* backFrom(log: Log, end: number): AsyncGenerator<SessionEvent, void> {
  for (let to = end; to > 0; to -= STRETCH) {
    const from = Math.max(0, to - STRETCH);
    // eslint-disable-next-line no-await-in-loop -- most of a long log is never read
    yield* (await log.readEvents(from as SessionLogOffset, to as SessionLogOffset)).toReversed();
  }
}
