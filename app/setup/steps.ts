// What stands between the person and their work on this computer, as the step that takes it away.

import type { HostStatus } from "../connection/here";

/** What is missing. Each is part of one of three steps: dsh, our plugin in it, and a model key. */
export type Missing = Exclude<HostStatus, { state: "starting" | "ready" | "offline" }>;

const STEP: Record<Missing["state"], 1 | 2 | 3> = {
  noNode: 1,
  notInstalled: 1,
  otherDsh: 1,
  noPnpm: 2,
  noPlugin: 2,
  otherPlugin: 2,
  noModelKey: 3,
};

/** `undefined` while nothing is, or nobody knows yet. */
export function missing(status: HostStatus): Missing | undefined {
  return status.state === "starting" || status.state === "ready" || status.state === "offline" ? undefined : status;
}

export const stepOf = ({ state }: Missing) => STEP[state];
