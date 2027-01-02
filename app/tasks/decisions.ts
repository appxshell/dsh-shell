// What a task waits for the person to decide, and how they reply.

import { type Part, type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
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
  for (const asked of (task.status.message?.parts ?? []).map(askedIn)) {
    const request = requests.get(asked.requestId) ?? { id: asked.requestId, task, decisions: [] };
    request.decisions.push(asked);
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

/** What an action comes to, for a person who has to allow it. */
export interface Action {
  /** What it does, in the words of who asks. Empty when they don't say. */
  what: string;
  /** Why it is needed. Empty when nobody says. */
  why: string;
  /** How far it could reach, in dsh's words for that. Empty when it isn't about that. */
  reach: string;
  /** What exactly would run. Empty when the tool runs no command. */
  command: string;
  /** All else it would run with, a line for each thing. */
  rest: string;
}

/** Dsh's own tools say what they do and why among what they are run with. Of another tool the person sees all of that. */
export function actionOf({ text, toolInput }: Asked): Action {
  const input = fieldsOf(toolInput);
  const field = (name: string) => (typeof input?.[name] === "string" ? input[name] : "");
  const command = field("command");
  // Another tool can mean something else by the same names.
  const reach = field("sandbox_permissions");
  const what = command === "" ? "" : field("description");
  const why = reach === "" ? "" : field("justification");
  const shown = new Set([command && "command", what && "description", why && "justification"]);
  const others = Object.entries(input ?? {}).filter(([name]) => !shown.has(name));
  // dsh puts more around the reason: the other computer, when a command isn't for its own.
  const reason: [string, string][] = why === "" ? [] : [["reason", text]];
  return {
    what,
    why: why === "" ? text : why,
    reach,
    command,
    rest: input === undefined ? toolInput : inLines([...others, ...reason]),
  };
}

/** One thing that was asked, and what the person said to it. */
export interface Settled {
  asked: Asked;
  answer: Answer;
  /** What they said in words of their own. */
  words: string;
}

/** What a message on the timeline has settled: each thing that was asked is followed by its answer. */
export function settledIn(parts: Part[]): Settled[] {
  const asked = new Map(parts.filter(isAbout("dsh.decision")).map((part) => [askedIn(part).id, askedIn(part)]));
  return parts.filter(isAbout("dsh.answer")).flatMap((part) => {
    const answer = fromJson(AnswerSchema, part.metadata?.["dsh.answer"] ?? {}, LENIENT);
    const about = asked.get(answer.decisionId);
    return about === undefined ? [] : [{ asked: about, answer, words: textOf(part) }];
  });
}

const isAbout =
  (what: string) =>
  ({ metadata }: Part) =>
    metadata?.[what] !== undefined;

function askedIn(part: Part): Asked {
  const decision = fromJson(DecisionSchema, part.metadata?.["dsh.decision"] ?? {}, LENIENT);
  const text = textOf(part);
  // Of a tool of an MCP server it says which one that is, as the person calls it, and dsh's name for it says so once more.
  const [, own] = /^mcp__.+?__(.+)$/.exec(decision.tool) ?? [];
  return own === undefined ? { ...decision, text } : { ...decision, text: "", tool: `${text} · ${own}` };
}

function textOf({ content }: Part): string {
  return content.case === "text" ? content.value : "";
}

function fieldsOf(json: string): Record<string, JsonValue> | undefined {
  try {
    const input = JSON.parse(json) as JsonValue;
    return typeof input === "object" && input !== null && !Array.isArray(input) ? input : undefined;
  } catch {
    return undefined;
  }
}

function inLines(fields: [string, JsonValue][]): string {
  return fields
    .map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join("\n");
}
