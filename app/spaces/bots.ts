// What the app calls the Bots that the host has, and those to pick from.

import type { Bot } from "@appxshell/dsh-protocol/dsh";
import { t } from "nsh/i18n";

import type { Followed } from "../connection/follow";

/** Who leads a space unless the person picks another. */
export const GENERAL = "general";

/** The same in every language. */
export const SUPERAGENT = "SuperAgent";

interface BuiltIn {
  name: string;
  covers: () => string;
  examples: () => string[];
}

/** The host tells what they do in English. */
const BUILT_IN: Record<string, BuiltIn> = {
  general: {
    name: "General Bot",
    covers: () => t("bots.general"),
    examples: () => [t("bots.general_example"), t("bots.general_example_2")],
  },
  researcher: {
    name: "Researcher",
    covers: () => t("bots.researcher"),
    examples: () => [t("bots.researcher_example"), t("bots.researcher_example_2")],
  },
  writer: {
    name: "Writer",
    covers: () => t("bots.writer"),
    examples: () => [t("bots.writer_example"), t("bots.writer_example_2")],
  },
};

/** One that nobody knows goes by its id. */
export const botName = ({ bots }: Pick<Followed, "bots">, id: string): string =>
  BUILT_IN[id]?.name ?? bots().find((bot) => bot.id === id)?.card?.name ?? id;

/** What it is there for, in a line. */
export const coversOf = ({ id, card }: Bot): string => BUILT_IN[id]?.covers() ?? card?.description ?? "";

/** What a person could ask it for. */
export const examplesOf = ({ id, card }: Bot): string[] =>
  BUILT_IN[id]?.examples() ?? card?.skills.flatMap(({ examples }) => examples) ?? [];

/** Each Bot to pick from, with what it does. */
export const botsToPick = (followed: Pick<Followed, "bots">) =>
  followed
    .bots()
    .filter(({ archived }) => !archived)
    .map((bot) => ({ value: bot.id, label: botName(followed, bot.id), description: coversOf(bot) }));
