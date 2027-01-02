// When something is due, in the person's words.

import {
  type Schedule,
  Schedule_State as State,
  type Timing,
  Timing_Repeat as Repeat,
} from "@appxshell/dsh-protocol/dsh";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import { locale, localeSettings } from "nsh";
import { t } from "nsh/i18n";
import { shortDateTime, shortTime } from "xshell-ui";

import { inLocalTime } from "../deliverables/time";

export { Repeat, State };

/** A month can have no more days. As the day of a schedule it is the last one of every month. */
export const LAST_DAY = 31;

const WEEK = [1, 2, 3, 4, 5, 6, 7];
const WEEKEND = [6, 7];

/** The days of a week as ISO 8601 numbers them, in the order that the person's system has them. */
export function week(): { day: number; name: string }[] {
  const first = localeSettings().firstDayOfWeek;
  return WEEK.map((day) => ((day + first - 2) % WEEK.length) + 1).map((day) => ({ day, name: nameOf(day) }));
}

/** January 1 was a Monday then. */
const nameOf = (day: number) =>
  new Intl.DateTimeFormat(locale(), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(2024, 0, day));

/** The device's time zone, for times that the person sets here. Empty, which is the host's, where it has no name. */
export function zoneHere(): string {
  const { timeZone } = localeSettings();
  return /^(UTC|[A-Za-z_]+\/.+)$/.test(timeZone) ? timeZone : "";
}

/** As "YYYY-MM-DD", where the person is. */
export function tomorrow(): string {
  const now = new Date();
  const day = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  return day.toISOString().slice(0, 10);
}

/** How often and when, such as "Every day at 08:00". */
export function when(timing: Timing | undefined): string {
  if (timing === undefined) return "";
  const { time, timeZone } = timing;
  const often = oftenIn(timing);
  // By its name, so that it also shows where the clocks are the same just now.
  return timing.repeat === Repeat.UNSPECIFIED || timeZone === zoneHere() || time === ""
    ? often
    : `${often} (${timeZone})`;
}

function oftenIn({ repeat, time, date, weekdays, dayOfMonth }: Timing): string {
  switch (repeat) {
    case Repeat.ONCE:
      return shortDateTime(`${date}T${time}`);
    case Repeat.DAILY:
      return t("schedules.daily_at", { time: shortTime(time) });
    case Repeat.WEEKLY:
      return weekly(weekdays, shortTime(time));
    case Repeat.MONTHLY:
      if (dayOfMonth === LAST_DAY) return t("schedules.last_day_at", { time: shortTime(time) });
      return t("schedules.monthly_at", { day: String(dayOfMonth), time: shortTime(time) });
    case Repeat.UNSPECIFIED:
      return t("schedules.own_rule");
  }
}

function weekly(weekdays: number[], time: string): string {
  if (weekdays.length === WEEK.length) return t("schedules.daily_at", { time });
  if (weekdays.length === WEEK.length - WEEKEND.length && !weekdays.some((day) => WEEKEND.includes(day))) {
    return t("schedules.workdays_at", { time });
  }
  const names = week().flatMap(({ day, name }) => (weekdays.includes(day) ? [name] : []));
  return t("schedules.weekly_at", { days: names.join(t("contents.and")), time });
}

/** When it is due next, or why it isn't. */
export function next({ state, nextAt, lastAt }: Schedule): string {
  if (state === State.PAUSED) return t("schedules.paused");
  if (state !== State.ENDED) {
    return nextAt === undefined ? "" : t("schedules.next", { time: inLocalTime(timestampMs(nextAt)) });
  }
  return lastAt === undefined ? t("schedules.over") : t("schedules.was", { time: inLocalTime(timestampMs(lastAt)) });
}
