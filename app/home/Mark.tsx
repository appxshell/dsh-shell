// The mark of DSH Shell, as in its icon.

import { Icon } from "xshell-ui";

const MARK = [
  ["path", "M4.5 5 11 12l-6.5 7"],
  ["path", "M19.5 5 13 12l6.5 7"],
] as const;

export function Mark(props: { size: number }) {
  return <Icon paths={MARK} size={props.size} strokeWidth={3.5} tone="accent" />;
}
