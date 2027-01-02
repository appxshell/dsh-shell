import { shortDateTime } from "xshell-ui";

const MINUTE = 60_000;

/** A moment, in milliseconds, as the person's system writes its date and time where they are. */
export function inLocalTime(moment: number): string {
  const offset = new Date(moment).getTimezoneOffset() * MINUTE;
  return shortDateTime(new Date(moment - offset).toISOString().slice(0, 19));
}
