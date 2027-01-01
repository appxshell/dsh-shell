// What the person reads when a server can't be used. link's components say themselves why pairing failed.

import { t } from "nsh/i18n";

import { ServerError } from "./index";

export function inWords(error: unknown): string {
  if (error instanceof ServerError) {
    switch (error.name) {
      case "dshOfflineError":
        return t("trouble.dsh_offline");
      case "dshNoPluginError":
        return t("trouble.no_plugin");
      case "dshOtherVersionError":
        return t("trouble.other_version");
    }
  }
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (code === "ERR_LINK_NOT_PAIRED") return t("trouble.not_paired");
  // Whatever broke off is tried again, and the server's name has a badge that says whether it can be reached.
  if (typeof code === "string") return t("trouble.server_offline");
  return error instanceof Error ? error.message : String(error);
}
