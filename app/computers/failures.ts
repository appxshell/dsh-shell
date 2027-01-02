// Why pairing with a computer, or leaving one, went wrong, in words for a person: by the codes in link's reference.

import { t } from "nsh/i18n";

const FAILURES = [
  "ERR_LINK_INVALID_CODE",
  "ERR_LINK_USED",
  "ERR_LINK_EXPIRED",
  "ERR_LINK_UNKNOWN_CODE",
  "ERR_LINK_UNREACHABLE",
  "ERR_LINK_HOST_FAILED",
  "ERR_LINK_NOT_UNDERSTOOD",
  "ERR_LINK_NOT_SAVED",
] as const;

export function failureInWords(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  const known = FAILURES.find((failure) => failure === code);
  if (known) return t(`failures.${known}`);
  return error instanceof Error ? error.message : String(error);
}
