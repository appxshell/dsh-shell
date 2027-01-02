// Whether a computer can be reached now, and by which path.

import { t } from "nsh/i18n";
import type { HostPresence } from "xshell-link-nsh";
import { Badge } from "xshell-ui";

const TONES = { connecting: "neutral", online: "success", offline: "neutral", notPaired: "warning" } as const;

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

export function PresenceBadge(props: { presence: HostPresence; testID?: string }) {
  return <Badge label={presenceInWords(props.presence)} tone={TONES[props.presence.state]} testID={props.testID} />;
}
