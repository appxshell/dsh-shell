// The Bots that the plugin has. They come with it, and the protocol doesn't tell of them yet.

import { t } from "nsh/i18n";

/** Who leads a space unless the person picks another. */
export const GENERAL = "general";

/** What the app calls each, by its id. The plugin tells the agents the same names. */
const NAMES: Record<string, Parameters<typeof t>[0]> = {
  general: "bots.general_name",
  researcher: "bots.researcher_name",
  writer: "bots.writer_name",
};

/** The same in every language. */
export const SUPERAGENT = "SuperAgent";

/** One that came with a newer plugin goes by the name that the plugin gives it, or else by its id. */
export function botName(id: string, given = id): string {
  const name = NAMES[id];
  return name === undefined ? given : t(name);
}

/** Each Bot to pick from, with what it does. */
export function bots(): { value: string; label: string; description: string }[] {
  return [
    { value: GENERAL, label: botName(GENERAL), description: t("bots.general") },
    { value: "researcher", label: botName("researcher"), description: t("bots.researcher") },
    { value: "writer", label: botName("writer"), description: t("bots.writer") },
  ];
}
