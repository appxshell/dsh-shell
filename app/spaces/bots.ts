// The Bots that the plugin has. They come with it, and the protocol doesn't tell of them yet.

import { t } from "nsh/i18n";

/** Who leads a space unless the person picks another. */
export const GENERAL = "general";

/** By their ids. The names are the ones they go by in what they say. */
const NAMES: Record<string, string> = { general: "General Bot", researcher: "Researcher", writer: "Writer" };

/** The same in every language. */
export const SUPERAGENT = "SuperAgent";

/** One that came with a newer plugin goes by its id. */
export const botName = (id: string) => NAMES[id] ?? id;

/** Each Bot to pick from, with what it does. */
export function bots(): { value: string; label: string; description: string }[] {
  return [
    { value: GENERAL, label: botName(GENERAL), description: t("bots.general") },
    { value: "researcher", label: botName("researcher"), description: t("bots.researcher") },
    { value: "writer", label: botName("writer"), description: t("bots.writer") },
  ];
}
