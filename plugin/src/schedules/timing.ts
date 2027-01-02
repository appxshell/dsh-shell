// When a schedule is due: upstream's rules in the protocol's words, and back. Upstream takes many more kinds of rule than
// the app has a form for, and agents write all of theirs as RFC 5545's.

import { type Timing, Timing_Repeat as Repeat, TimingSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape } from "@bufbuild/protobuf";
import type { ScheduleRecord, ScheduleTiming } from "@deepseek-ai/dsh-schedule";

/** As upstream takes them. What is wrong with one it says itself. */
export function toUpstream({ repeat, time, date, weekdays, dayOfMonth, timeZone }: Timing): ScheduleTiming | undefined {
  const zone = timeZone === "" ? hostZone() : timeZone;
  const clock = `${time}:00`;
  switch (repeat) {
    case Repeat.ONCE:
      return { kind: "at", at: { date, time: clock, time_zone: zone } };
    case Repeat.DAILY:
      return { kind: "daily", daily: { time: clock, time_zone: zone } };
    case Repeat.WEEKLY:
      return { kind: "weekly", weekly: { time: clock, time_zone: zone, weekdays } };
    case Repeat.MONTHLY:
      if (dayOfMonth < 1 || dayOfMonth > LONGEST_MONTH || !CLOCK.test(time)) return undefined;
      return { kind: "rrule", rrule: monthly(dayOfMonth, time, zone) };
    case Repeat.UNSPECIFIED:
      return undefined;
  }
}

/** In the protocol's words. Only its time zone, when there are none for it. */
export function fromUpstream(record: ScheduleRecord): Timing {
  return create(TimingSchema, inWords(record));
}

/** As an agent is told of it. */
export function inEnglish({ repeat, time, date, weekdays, dayOfMonth, timeZone }: Timing): string {
  const at = `at ${time} (${timeZone})`;
  switch (repeat) {
    case Repeat.ONCE:
      return `once on ${date} ${at}`;
    case Repeat.DAILY:
      return `every day ${at}`;
    case Repeat.WEEKLY:
      return `every ${weekdays.map((day) => DAYS[day - 1]).join(", ")} ${at}`;
    case Repeat.MONTHLY:
      return `every month on day ${dayOfMonth}, or the last one there is, ${at}`;
    case Repeat.UNSPECIFIED:
      return `by a rule of its own (${timeZone})`;
  }
}

type Words = MessageInitShape<typeof TimingSchema>;

const LONGEST_MONTH = 31;
/** Every month has this many days. */
const SHORTEST_MONTH = 28;
const CLOCK = /^\d{2}:\d{2}$/;
const MINUTES = 5;

const hostZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

function inWords(record: ScheduleRecord): Words {
  switch (record.kind) {
    case "after":
    case "at":
      return once(record.scheduledAt, hostZone());
    case "every":
      return { timeZone: hostZone() };
    case "daily":
      return { repeat: Repeat.DAILY, time: record.time.slice(0, MINUTES), timeZone: record.timeZone };
    case "weekly": {
      const { time, timeZone, weekdays } = record;
      return { repeat: Repeat.WEEKLY, time: time.slice(0, MINUTES), weekdays, timeZone };
    }
    case "cron":
      return { timeZone: record.timeZone };
    case "rrule":
      return ofRule(record.rrule, record.scheduledAt);
  }
}

/** The date and the time that a clock in this zone shows at that moment. */
function once(at: string, timeZone: string): Words {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  });
  const [date = "", time = ""] = format.format(new Date(at)).split(", ");
  return { repeat: Repeat.ONCE, date, time, timeZone };
}

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** On a day that not every month has, the last one that it does have. */
function monthly(day: number, time: string, zone: string): string {
  const days =
    day <= SHORTEST_MONTH
      ? `BYMONTHDAY=${day}`
      : `BYMONTHDAY=${[...Array(day - SHORTEST_MONTH + 1).keys()].map((more) => SHORTEST_MONTH + more).join(",")};BYSETPOS=-1`;
  // Any first day that is over will do: the rule says all else. January has every day of a month.
  const start = `20200101T${time.replace(":", "")}00`;
  return `DTSTART;TZID=${zone}:${start}\nRRULE:FREQ=MONTHLY;${days}`;
}

/** What an agent wrote, when it comes to one of the times that the protocol has words for. */
function ofRule(rule: string, scheduledAt: string): Words {
  const [, zone = "UTC", date = "", clock = ""] = /^DTSTART(?:;TZID=([^:]+))?:(\d{8})T(\d{4})/.exec(rule) ?? [];
  const [, text = ""] = /RRULE:(.+)$/.exec(rule) ?? [];
  const parts = new Map(text.split(";").map((part) => part.split("=", 2) as [string, string]));
  const take = (name: string): string | undefined => {
    const value = parts.get(name);
    parts.delete(name);
    return value;
  };
  const other: Words = { timeZone: zone };
  const freq = take("FREQ");
  const count = take("COUNT");
  // Where a week starts only matters to those that leave weeks out.
  take("WKST");
  if ((take("INTERVAL") ?? "1") !== "1") return other;
  const hour = take("BYHOUR") ?? clock.slice(0, 2);
  const minute = take("BYMINUTE") ?? clock.slice(2);
  if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || (take("BYSECOND") ?? "0") !== "0") return other;
  if (count === "1") return once(scheduledAt, zone);
  if (count !== undefined) return other;
  const byDay = take("BYDAY")
    ?.split(",")
    .map((day) => DAYS.indexOf(day) + 1);
  const byMonthDay = take("BYMONTHDAY");
  const last = take("BYSETPOS");
  // What is left says something that the protocol has no words for.
  if (parts.size > 0 || byDay?.includes(0) === true) return other;
  const at = { time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`, timeZone: zone };
  const start = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`);
  const plain = byMonthDay === undefined && last === undefined;
  if (plain && ((freq === "DAILY" && byDay !== undefined) || freq === "WEEKLY")) {
    // Sunday is 0 there.
    const weekdays = byDay ?? [start.getUTCDay() || DAYS.length];
    return { ...at, repeat: Repeat.WEEKLY, weekdays: weekdays.toSorted((one, next) => one - next) };
  }
  if (plain && freq === "DAILY") return { ...at, repeat: Repeat.DAILY };
  const dayOfMonth =
    byDay === undefined && freq === "MONTHLY" ? dayIn(byMonthDay ?? String(start.getUTCDate()), last) : 0;
  return dayOfMonth === 0 ? other : { ...at, repeat: Repeat.MONTHLY, dayOfMonth };
}

/** The day of a month that is meant, where the last one stands in for those that a month doesn't have. */
function dayIn(days: string, position: string | undefined): number {
  const numbers = days.split(",").map(Number);
  const [first = 0] = numbers;
  const latest = numbers.at(-1) ?? 0;
  if (position === undefined) {
    if (numbers.length > 1) return 0;
    if (first === -1) return LONGEST_MONTH;
    // Upstream leaves out the months that don't have it.
    return first > 0 && first <= SHORTEST_MONTH ? first : 0;
  }
  const inARow = numbers.every((day, index) => day === SHORTEST_MONTH + index);
  return position === "-1" && inARow ? latest : 0;
}
