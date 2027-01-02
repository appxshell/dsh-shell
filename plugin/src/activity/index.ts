// What the lead of a Space did, step by step, and what the person allowed it or refused. dsh's session logs keep it; here
// it is read from them.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import { Answer_Verdict as Verdict, type Step, Step_Kind as Kind, StepSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import type { SessionEvent, SessionId, SessionLogOffset } from "@deepseek-ai/dsh-session";

import { askedBefore, callBefore, type Log, STRETCH } from "../decisions/answered.ts";
import { botName } from "../roster/bots.ts";
import { handedBack, placeIn } from "../timeline/messages.ts";
import { type Call, type Names, short, whatOf } from "./steps.ts";

/** A log that is read from its end. */
export type Ending = Log & { readonly seq: number };

/** At most `most` steps, the latest first, or the latest before the place `before`. And the place to go on from. */
export async function stepsIn(
  log: Ending,
  session: SessionId,
  names: Names,
  most: number,
  before: number = log.seq,
): Promise<{ steps: Step[]; earlier?: number }> {
  const steps: Step[] = [];
  /** The calls that came to nothing. How one went comes after it in the log, so the reading starts a little later. */
  const failed = new Set<string>();
  const last = Math.min(before, log.seq);
  for (let end = Math.min(last + STRETCH, log.seq); end > 0; end -= STRETCH) {
    const start = Math.max(0, end - STRETCH);
    // eslint-disable-next-line no-await-in-loop -- most of a long log is never read
    const events = await log.readEvents(start as SessionLogOffset, end as SessionLogOffset);
    for (const [at, event] of [...events.entries()].toReversed()) {
      if (event.type === "tool/result" && event.data.message.isError === true)
        failed.add(event.data.message.toolCallId);
      if (start + at >= last) continue;
      // eslint-disable-next-line no-await-in-loop -- only an approval has to be looked up, and there are few
      const step = await stepIn(log, session, names, event, failed);
      if (step === undefined) continue;
      if (steps.length === most) return { steps, earlier: start + at + 1 };
      steps.push(step);
    }
  }
  return { steps };
}

/** What was done with this event, if it is something that the person is told. */
export async function stepIn(
  log: Log,
  session: SessionId,
  names: Names,
  event: SessionEvent,
  failed: ReadonlySet<string> = new Set(),
): Promise<Step | undefined> {
  const step = (init: MessageInitShape<typeof StepSchema>): Step =>
    create(StepSchema, { id: placeIn(session, event.seq), at: timestampFromMs(event.time), ...init });
  if (event.type === "tool/call") {
    const what = whatOf(event.data, names);
    return what && step({ ...what, failed: failed.has(event.data.callId) });
  }
  if (event.type === "approval/decided") {
    const { id, outcome } = event.data;
    // It was withdrawn, or nobody could be asked.
    if (outcome !== "allowed-once" && outcome !== "rejected") return undefined;
    const call = await callAsked(log, event.seq, id);
    const what = call && whatOf(call, names);
    return what && step({ ...what, verdict: outcome === "rejected" ? Verdict.REFUSED : Verdict.ALLOWED });
  }
  const back = handedBack(event);
  if (back !== undefined) {
    const whom = botName(back.bot);
    if (back.outcome === TaskState.CANCELED) return step({ kind: Kind.WAS_STOPPED, whom });
    return step({ kind: Kind.GOT_WORK_BACK, whom, failed: back.outcome !== TaskState.COMPLETED });
  }
  if (event.type === "turn/end") {
    const { reason } = event.data;
    if (reason.kind === "aborted" && reason.reason.kind === "user") return step({ kind: Kind.WAS_STOPPED });
    if (reason.kind === "error") return step({ kind: Kind.BROKE_OFF, about: short(reason.error.message) });
  }
  return undefined;
}

/** The call that the person was asked about. */
async function callAsked(log: Log, end: number, id: string): Promise<Call | undefined> {
  const asked = await askedBefore(log, end, id);
  if (asked === undefined) return undefined;
  const call = asked.callId === undefined ? undefined : await callBefore(log, end, asked.callId);
  return call ?? { name: asked.toolName, arguments: "{}" };
}
