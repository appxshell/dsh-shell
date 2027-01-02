// Whether a computer can be reached now, and by which path.

import { t } from "nsh/i18n";
import type { HostPresence } from "xshell-link-nsh";

/** A computer's presence, for a person to read. */
export function presenceInWords(presence: HostPresence): string {
  switch (presence.state) {
    case "connecting":
      return t("presence.connecting");
    case "online":
      return t(`presence.${presence.path}`, { round_trip: presence.roundTrip });
    case "offline":
      return t("presence.offline");
    case "notPaired":
      return t("presence.not_paired");
  }
}

/** The same where there is room for no more than a word. */
export const briefly = (presence: HostPresence) =>
  presence.state === "online" ? t("presence.online") : presenceInWords(presence);
