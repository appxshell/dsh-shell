// One thing that was said in a space, or is being said. A row of a `List`, which gives it another line as the person
// scrolls, so it keeps nothing of its own.

import { computed, View } from "nsh";
import { TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { Button, Text } from "xshell-ui";

import type { Line } from "./conversation";

/**
 * Agents write Markdown. A picture in it would be fetched from wherever a page that they read wants it from, with what
 * the address says, so its description shows instead.
 */
const MARKDOWN = { html: false, images: false } as const;

export function Said(props: { line: Line & { growing?: boolean }; onAgain: () => void }) {
  const mine = computed(() => props.line.mine);
  return (
    <View testID={mine() ? "mine" : "theirs"} class={mine() ? "items-end gap-1" : "items-start gap-1"}>
      <View
        class={
          "max-w-4/5 gap-1 rounded-(--radius-container) px-(--space-container) py-2 " +
          (mine() ? "bg-selection" : "bg-muted") +
          (props.line.state === "said" ? "" : " opacity-60")
        }
      >
        <If when={mine()} else={<Theirs line={props.line} />}>
          <Text>{props.line.text}</Text>
        </If>
      </View>
      <If when={props.line.state === "failed"}>
        <Button variant="ghost" label={t("talk.not_sent")} onPress={props.onAgain} />
      </If>
    </View>
  );
}

function Theirs(props: { line: Line & { growing?: boolean } }) {
  return (
    <>
      <If when={props.line.from !== ""}>
        {/* Not part of what is said, so a copy leaves it out. */}
        <Text role="caption" tone="muted" style={{ userSelect: "none" }}>
          {props.line.from}
        </Text>
      </If>
      <TextView
        class="text-(length:--text-body) leading-(--text-body--line-height)"
        markdown={props.line.text}
        options={{ ...MARKDOWN, streaming: props.line.growing === true }}
        links="open"
      />
    </>
  );
}
