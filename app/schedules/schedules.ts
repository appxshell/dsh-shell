// What the person does with what is done at set times. What comes of it is told to everyone who follows the host.

import { CreateScheduleRequestSchema, type Timing, UpdateScheduleRequestSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { t } from "nsh/i18n";

import { type Connection, HostError, type Request } from "../connection/index";
import { inWords } from "../connection/trouble";
import { Repeat } from "./timing";

/** The most characters that a title can have. */
export const LONGEST_TITLE = 120;

export async function setUp(host: Connection, schedule: MessageInitShape<typeof CreateScheduleRequestSchema>) {
  const request = create(CreateScheduleRequestSchema, schedule);
  await host.call("CreateSchedule", toJson(CreateScheduleRequestSchema, request) as Request);
}

export async function change(host: Connection, schedule: MessageInitShape<typeof UpdateScheduleRequestSchema>) {
  const request = create(UpdateScheduleRequestSchema, schedule);
  await host.call("UpdateSchedule", toJson(UpdateScheduleRequestSchema, request) as Request);
}

export const runNow = (host: Connection, scheduleId: string) => host.call("RunSchedule", { scheduleId });
export const remove = (host: Connection, scheduleId: string) => host.call("DeleteSchedule", { scheduleId });

/** Why it couldn't be kept. The form lets nothing else through that the host refuses. */
export function whyNot(error: unknown, timing: Timing | undefined): string {
  const refused = error instanceof HostError && error.name === "InvalidParamsError";
  if (refused && timing?.repeat === Repeat.ONCE) return t("schedules.past");
  return inWords(error);
}
