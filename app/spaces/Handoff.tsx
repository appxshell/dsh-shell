// Work that went from a lead to a Bot, or came back: one line, which opens to what was said with it.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import { View } from "nsh";
import { TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { Icon, ListRow, Text } from "xshell-ui";

import type { HandedOn, Line } from "./conversation";
import { MARKDOWN } from "./Said";

type HandoffProps = { line: Line; handoff: HandedOn; open: boolean; onToggle: () => void };

/** Keeps nothing of its own, as a row of a `List` can't. */
export function Handoff(props: HandoffProps) {
  const what = () => inWords(props.line.from, props.handoff);
  const opens = () => props.line.text !== "";
  return (
    <View testID="handoff" class="gap-1">
      <ListRow
        title={what()}
        {...(opens() && { expanded: props.open, onPress: props.onToggle })}
        leading={<Icon name={props.open && opens() ? "chevron-down" : "chevron-right"} size={14} tone="muted" />}
      >
        <Text role="caption" tone="muted" numberOfLines={2}>
          {what()}
        </Text>
      </ListRow>
      <If when={props.open && opens()}>
        <View class="border-border ml-5 border-l pl-3">
          <TextView
            class="text-(length:--text-body) leading-(--text-body--line-height)"
            markdown={props.line.text}
            options={MARKDOWN}
            links="open"
          />
        </View>
      </If>
    </View>
  );
}

function inWords(from: string, { to, title, outcome }: HandedOn): string {
  if (outcome === TaskState.COMPLETED) return t("handoff.back", { from, to });
  if (outcome === TaskState.CANCELED) return t("handoff.stopped", { from });
  if (outcome !== TaskState.UNSPECIFIED) return t("handoff.failed", { from });
  return title === "" ? t("handoff.more", { from, to }) : t("handoff.out", { from, to, title });
}
