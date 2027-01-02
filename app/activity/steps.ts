// What a lead or a Bot does, in words: while it is at it, and once it is done.

import { type Step, Step_Kind as Kind } from "@appxshell/dsh-protocol/dsh";
import { t } from "nsh/i18n";

const NAMES = {
  [Kind.UNSPECIFIED]: "used",
  [Kind.SEARCHED_WEB]: "searched_web",
  [Kind.READ_PAGE]: "read_page",
  [Kind.READ_FILE]: "read_file",
  [Kind.SEARCHED_FILES]: "searched_files",
  [Kind.WROTE_FILE]: "wrote_file",
  [Kind.RAN_COMMAND]: "ran_command",
  [Kind.USED_TOOL]: "used",
  [Kind.USED_SKILL]: "used_skill",
  [Kind.PLANNED]: "planned",
  [Kind.HANDED_WORK]: "handed_work",
  [Kind.STOPPED_WORK]: "stopped_work",
  [Kind.GOT_WORK_BACK]: "got_work_back",
  [Kind.WROTE_TO_SPACE]: "wrote_to_space",
  [Kind.ASKED]: "asked",
  [Kind.HANDED_OVER]: "handed_over",
  [Kind.BROKE_OFF]: "broke_off",
  [Kind.WAS_STOPPED]: "was_stopped",
} as const satisfies Record<Kind, string>;

/** A host newer than this app can tell of steps that this app has no words for. */
const nameOf = ({ kind }: Step) => (NAMES as Partial<Record<Kind, (typeof NAMES)[Kind]>>)[kind] ?? "used";
const whomOf = ({ kind, whom }: Step) =>
  whom === "" && kind === Kind.WROTE_TO_SPACE ? t("steps.another_space") : whom;

/** What was done, without what it was about. */
export const doneInWords = (step: Step) =>
  step.kind === Kind.WAS_STOPPED && step.whom !== ""
    ? t("steps.bot_stopped", { whom: step.whom })
    : t(`steps.done.${nameOf(step)}`, { whom: whomOf(step) });

/** The same as something to do, with what it is about. */
export function stepInWords(step: Step): string {
  const what = t(`steps.to_do.${nameOf(step)}`, { whom: whomOf(step) });
  return step.about === "" ? what : t("steps.about", { what, about: step.about });
}

/** What is going on now. */
export const nowInWords = (step: Step) => t("steps.now", { what: stepInWords(step) });
