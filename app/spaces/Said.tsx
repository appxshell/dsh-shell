// One thing that was said in a space, or is being said. A row of a `List`, which gives it another line as the person
// scrolls, so it keeps nothing of its own.

import { Decision_Kind } from "@appxshell/dsh-protocol/dsh";
import { computed, View } from "nsh";
import { TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { Button, Card, ListGroup, Spinner, Text } from "xshell-ui";

import { FileRow } from "../deliverables/DeliverableList";
import { actionOf, type Asked, type Settled, Verdict } from "../tasks/decisions";
import { lookInWords } from "../tasks/looks";
import type { Line } from "./conversation";

/**
 * Agents write Markdown. A picture in it would be fetched from wherever a page that they read wants it from, with what
 * the address says, so its description shows instead.
 */
export const MARKDOWN = { html: false, images: false } as const;

/** `who` is who said it, in words. */
type SaidProps = {
  line: Line & { growing?: boolean };
  who: string;
  onAgain: () => void;
  onOpen: (url: string) => void;
};

export function Said(props: SaidProps) {
  return (
    <If when={props.line.files.length > 0} else={<Words {...props} />}>
      <Card testID="handed-over" class="w-full max-w-4/5 self-start">
        <ListGroup accessibilityLabel={t("deliverables.handed_over", { who: props.line.from })}>
          <ListHeading text={t("deliverables.handed_over", { who: props.line.from })} />
          <Each of={props.line.files} key={({ url }) => url}>
            {(file) => <FileRow title={file().name} onPress={() => props.onOpen(file().url)} />}
          </Each>
        </ListGroup>
      </Card>
    </If>
  );
}

function ListHeading(props: { text: string }) {
  return (
    <Text role="caption" tone="muted" class="px-3 pt-2">
      {props.text}
    </Text>
  );
}

function Words(props: SaidProps) {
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
        <If when={mine()} else={<Theirs line={props.line} who={props.who} />}>
          <If when={props.line.scheduled}>
            <Text role="caption" tone="muted" style={{ userSelect: "none" }}>
              {t("schedules.due")}
            </Text>
          </If>
          <If when={props.line.settled.length > 0} else={<Text>{props.line.text}</Text>}>
            <Each of={props.line.settled} key={({ asked }) => asked.id}>
              {(one) => <Answered settled={one()} />}
            </Each>
          </If>
        </If>
      </View>
      <If when={props.line.state === "failed"}>
        <Button variant="ghost" label={t("talk.not_sent")} onPress={props.onAgain} />
      </If>
    </View>
  );
}

function Answered(props: { settled: Settled }) {
  return (
    <View testID="settled">
      <Text role="caption" tone="muted">
        {aboutWhat(props.settled.asked)}
      </Text>
      <Text>{answerOf(props.settled)}</Text>
    </View>
  );
}

function aboutWhat(asked: Asked): string {
  if (asked.kind !== Decision_Kind.APPROVAL) return asked.text;
  const { what, why, command } = actionOf(asked);
  return what || lookInWords(asked) || why || command || asked.tool;
}

function answerOf({ answer: { verdict, selected }, words }: Settled): string {
  if (verdict === Verdict.ALLOWED) return t("decide.allowed");
  if (verdict === Verdict.REFUSED) return t("decide.refused");
  return [...selected, words].filter((given) => given !== "").join(", ") || t("decide.skipped");
}

function Theirs(props: Pick<SaidProps, "line" | "who">) {
  return (
    <>
      <If when={props.who !== ""}>
        {/* Not part of what is said, so a copy leaves it out. */}
        <Text role="caption" tone="muted" style={{ userSelect: "none" }}>
          {props.who}
        </Text>
      </If>
      <If when={props.line.between?.personsWords}>
        {(words) => (
          <View testID="persons-words" class="border-border border-l-2 pl-3">
            <Text role="caption" tone="muted">
              {t("talk.your_words")}
            </Text>
            <Text>{words()}</Text>
          </View>
        )}
      </If>
      <If
        when={props.line.text !== ""}
        else={<Spinner size={14} tone="muted" accessibilityLabel={t("talk.working")} />}
      >
        <TextView
          class="text-(length:--text-body) leading-(--text-body--line-height)"
          markdown={props.line.text}
          options={{ ...MARKDOWN, streaming: props.line.growing === true }}
          links="open"
        />
      </If>
    </>
  );
}
