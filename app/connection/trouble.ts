// What the person reads when a host can't be used. Why pairing failed is said in `computers/`.

import { t } from "nsh/i18n";

import { HostError } from "./index";

export function inWords(error: unknown): string {
  if (error instanceof HostError) {
    switch (error.name) {
      case "dshOfflineError":
        return t("trouble.dsh_offline");
      case "dshNoPluginError":
        return t("trouble.no_plugin");
      case "dshOtherVersionError":
        return t("trouble.other_version");
      case "dshOnlyHereError":
        return t("trouble.only_here");
    }
  }
  if (isNotPaired(error)) return t("trouble.not_paired");
  // Whatever broke off is tried again, and the host's name says whether it can be reached.
  if (typeof codeOf(error) === "string") return t("trouble.host_offline");
  return error instanceof Error ? error.message : String(error);
}

/** Whether the computer has taken this device off its list. */
export const isNotPaired = (error: unknown) => codeOf(error) === "ERR_LINK_NOT_PAIRED";

const codeOf = (error: unknown) => (error instanceof Error && "code" in error ? error.code : undefined);
