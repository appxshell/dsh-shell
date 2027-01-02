// How this computer stands, in words.

import { t } from "nsh/i18n";

import type { ThisComputer } from "../computers/this-computer";
import type { HostStatus } from "../connection/here";

const STATUS = {
  starting: "here.starting",
  ready: "here.ready",
  noNode: "here.not_installed",
  notInstalled: "here.not_installed",
  otherDsh: "here.other_dsh",
  noPnpm: "here.no_plugin",
  noPlugin: "here.no_plugin",
  otherPlugin: "here.other_plugin",
  noModelKey: "here.no_model_key",
  offline: "here.offline",
} as const;

export const statusInWords = ({ state }: HostStatus) => t(STATUS[state]);

/** The same in a word or two, for a list. */
export function shortStatusOf({ state }: HostStatus): string {
  if (state === "ready") return t("here.ready");
  return state === "starting" ? t("here.starting") : t("here.not_ready");
}

export function shortStatus(computer: ThisComputer): string {
  if (computer.state === "host") return shortStatusOf(computer.host.status());
  if (computer.state === "joined") return t("here.ready");
  return computer.state === "starting" ? t("here.starting") : t("here.not_ready");
}
