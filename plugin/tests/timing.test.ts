import { expect, test } from "bun:test";

import { Timing_Repeat as Repeat, TimingSchema } from "@appxshell/dsh-protocol/dsh";
import { create, toJson } from "@bufbuild/protobuf";
import type { ScheduleRecord } from "@deepseek-ai/dsh-schedule";

import { fromUpstream, toUpstream } from "../src/schedules/timing.ts";

const ZONE = "Asia/Shanghai";

/** What an agent's rule comes to for the person. */
function ofRule(rule: string, start = "20270101T083000", scheduledAt = "2027-01-04T00:30:00.000Z"): unknown {
  const rrule = `DTSTART;TZID=${ZONE}:${start}\nRRULE:${rule}`;
  const record = { kind: "rrule", id: "1", title: "", prompt: "", rrule, scheduledAt } as unknown as ScheduleRecord;
  const { timeZone, ...timing } = toJson(TimingSchema, fromUpstream(record)) as Record<string, unknown>;
  expect(timeZone).toBe(ZONE);
  return timing;
}

test("what agents write is put as the person would", () => {
  const daily = { repeat: "REPEAT_DAILY", time: "08:30" };
  const weekly = (weekdays: number[]) => ({ repeat: "REPEAT_WEEKLY", time: "08:30", weekdays });
  const monthly = (dayOfMonth: number) => ({ repeat: "REPEAT_MONTHLY", time: "08:30", dayOfMonth });
  expect(ofRule("FREQ=DAILY")).toEqual(daily);
  expect(ofRule("FREQ=DAILY;INTERVAL=1;BYHOUR=8;BYMINUTE=30;BYSECOND=0")).toEqual(daily);
  expect(ofRule("FREQ=DAILY;COUNT=1")).toEqual({ repeat: "REPEAT_ONCE", date: "2027-01-04", time: "08:30" });
  expect(ofRule("FREQ=WEEKLY;WKST=SU;BYDAY=FR,MO")).toEqual(weekly([1, 5]));
  // January 3 is a Sunday.
  expect(ofRule("FREQ=WEEKLY", "20270103T083000")).toEqual(weekly([7]));
  expect(ofRule("FREQ=DAILY;BYDAY=SA,SU")).toEqual(weekly([6, 7]));
  expect(ofRule("FREQ=MONTHLY", "20270115T083000")).toEqual(monthly(15));
  expect(ofRule("FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=7;BYMINUTE=5")).toEqual({ ...monthly(1), time: "07:05" });
  expect(ofRule("FREQ=MONTHLY;BYMONTHDAY=-1")).toEqual(monthly(31));
});

test("what there are no words for is said to be that", () => {
  const rules = [
    "FREQ=HOURLY",
    "FREQ=DAILY;INTERVAL=2",
    "FREQ=DAILY;COUNT=5",
    "FREQ=DAILY;BYHOUR=8,20",
    "FREQ=WEEKLY;UNTIL=20270201T000000Z",
    "FREQ=MONTHLY;BYDAY=1MO",
    "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
    // It leaves out February, and ours doesn't.
    "FREQ=MONTHLY;BYMONTHDAY=30",
    "FREQ=YEARLY",
  ];
  for (const rule of rules) expect(ofRule(rule)).toEqual({});
});

test("every day of a month comes back as it was", () => {
  for (const dayOfMonth of [1, 28, 29, 30, 31]) {
    const asked = create(TimingSchema, { repeat: Repeat.MONTHLY, time: "08:30", dayOfMonth, timeZone: ZONE });
    const upstream = toUpstream(asked);
    if (upstream?.kind !== "rrule") throw new Error("not a rule");
    const [, rule = ""] = upstream.rrule.split("RRULE:");
    expect(ofRule(rule, "20200101T083000")).toEqual({ repeat: "REPEAT_MONTHLY", time: "08:30", dayOfMonth });
  }
  expect(toUpstream(create(TimingSchema, { repeat: Repeat.MONTHLY, time: "08:30", dayOfMonth: 32 }))).toBe(undefined);
});
