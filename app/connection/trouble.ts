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
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (code === "ERR_LINK_NOT_PAIRED") return t("trouble.not_paired");
  // Whatever broke off is tried again, and the host's name has a badge that says whether it can be reached.
  if (typeof code === "string") return t("trouble.host_offline");
  return error instanceof Error ? error.message : String(error);
}
