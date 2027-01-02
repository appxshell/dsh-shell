// Leave for one of dsh's tools that only look at files: what it would look at, in plain words. They don't say it themselves.

import { t } from "nsh/i18n";

import type { Asked } from "./decisions";

/**
 * Dsh's tools that look at files, by what they are given to look for. Ours asks before they do outside a space's
 * folders.
 */
const LOOKS: Partial<Record<string, string>> = {
  read: "file_path",
  read_image: "file_path",
  glob: "pattern",
  grep: "pattern",
};

export const isLook = ({ tool }: Asked) => LOOKS[tool] !== undefined;

/** Empty for any other tool. */
export function lookInWords({ tool, toolInput }: Asked): string {
  const field = LOOKS[tool];
  if (field === undefined) return "";
  const what = t(field === "pattern" ? "steps.to_do.searched_files" : "steps.to_do.read_file");
  const about =
    givenIn(toolInput, field)
      .split(field === "pattern" ? "\n" : /[/\\]/)
      .at(-1) ?? "";
  return about === "" ? what : t("steps.about", { what, about });
}

function givenIn(toolInput: string, field: string): string {
  try {
    const given = (JSON.parse(toolInput) as Record<string, unknown>)[field];
    return typeof given === "string" ? given : "";
  } catch {
    return "";
  }
}
