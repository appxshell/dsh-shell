// What waits for the person to decide, each request on a card that they reply on: in the space it is about, and on the
// list of tasks.

import type { Task } from "@appxshell/dsh-protocol/a2a";
import { computed, type JSX, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, CheckboxGroup, Collapsible, RadioGroup, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import {
  type Action,
  actionOf,
  type Asked,
  type Given,
  isApproval,
  reply,
  type Request,
  requestsOf,
  Verdict,
} from "./decisions";

export function Decisions(props: { followed: Followed; tasks: Task[] }) {
  return (
    <Each of={props.tasks.flatMap(requestsOf)} key={({ id }) => id}>
      {(request) => <RequestCard followed={props.followed} request={request()} />}
    </Each>
  );
}

type ReplyProps = { request: Request; disabled: boolean; onReply: (given: Given[]) => Promise<void> };

function RequestCard(props: { followed: Followed; request: Request }) {
  const failed = signal(false);
  /** It takes a moment until the host tells that nobody waits any more, and the card goes. */
  const replied = signal(false);
  const disabled = () => replied() || props.followed.trouble() !== undefined;
  const send = async (given: Given[]) => {
    failed.set(false);
    try {
      await reply(props.followed.host, props.request, given);
      replied.set(true);
    } catch {
      failed.set(true);
    }
  };
  return (
    <Card testID="decision" class="gap-3 p-(--space-container)">
      <If
        when={isApproval(props.request)}
        else={<Questions request={props.request} disabled={disabled()} onReply={send} />}
      >
        <Approval request={props.request} disabled={disabled()} onReply={send} />
      </If>
      <If when={failed()}>
        <View accessibilityLiveRegion="polite">
          <Text tone="destructive">{t("decide.not_sent")}</Text>
        </View>
      </If>
    </Card>
  );
}

/** An action that a lead needs the person's leave for: in plain words first, and then all that it would do. */
function Approval(props: ReplyProps) {
  const asked = () => props.request.decisions[0];
  const action = computed(() => actionOf(asked()));
  const answer = (verdict: Verdict) => props.onReply([{ decisionId: asked().id, verdict }]);
  return (
    <>
      <View class="gap-1">
        <Text role="label">{t("decide.allow_question")}</Text>
        <If when={action().what !== ""}>
          <Text>{action().what}</Text>
        </If>
        <If when={action().why !== ""}>
          <Text>{t("decide.why", { why: action().why })}</Text>
        </If>
      </View>
      <Text role="caption">{riskOf(asked(), action())}</Text>
      <If
        when={action().command !== ""}
        else={
          <Exactly
            title={t(action().rest === "" ? "decide.uses" : "decide.tool", { tool: asked().tool })}
            text={action().rest}
          />
        }
      >
        <Exactly title={t("decide.command")} text={action().command} />
        <If when={action().rest !== ""}>
          <Collapsible title={t("decide.details")} testID="details">
            <Exact text={action().rest} />
          </Collapsible>
        </If>
      </If>
      <Buttons>
        <Button label={t("decide.refuse")} disabled={props.disabled} onPress={() => answer(Verdict.REFUSED)} />
        <Button
          variant="primary"
          label={t("decide.allow")}
          disabled={props.disabled}
          onPress={() => answer(Verdict.ALLOWED)}
        />
      </Buttons>
    </>
  );
}

/** Dsh's tools that look at files. Ours asks before they do outside a space's folders. */
const LOOKS = new Set(["read", "glob", "grep"]);

function riskOf({ tool }: Asked, { reach }: Action): string {
  if (LOOKS.has(tool)) return t("decide.risk.look");
  if (reach === "danger-full-access") return t("decide.risk.everything");
  if (reach === "workspace-write") return t("decide.risk.folders");
  return t("decide.risk.unknown");
}

function Exactly(props: { title: string; text: string }) {
  return (
    <View class="gap-1">
      <Text role="caption" tone="muted">
        {props.title}
      </Text>
      <If when={props.text !== ""}>
        <Exact text={props.text} />
      </If>
    </View>
  );
}

/** As the tool gets it, never cut short: whoever allows it must be able to see all of it. */
function Exact(props: { text: string }) {
  return (
    <View class="rounded-(--radius-container) bg-muted px-3 py-2">
      <Text role="caption" mono selectable>
        {props.text}
      </Text>
    </View>
  );
}

interface Draft {
  selected: string[];
  words: string;
}

const NOTHING: Draft = { selected: [], words: "" };

function Questions(props: ReplyProps) {
  /** By the questions' ids. */
  const drafts = signal<Record<string, Draft>>({});
  const draft = ({ id }: Asked) => drafts()[id] ?? NOTHING;
  const given = (): Given[] =>
    props.request.decisions
      .map((asked) => ({ decisionId: asked.id, selected: draft(asked).selected, words: draft(asked).words.trim() }))
      .filter(({ selected, words }) => selected.length > 0 || words !== "");
  return (
    <>
      <Each of={props.request.decisions} key={({ id }) => id}>
        {(asked) => (
          <Question
            asked={asked()}
            draft={draft(asked())}
            disabled={props.disabled}
            onChange={(changed) => drafts.set({ ...drafts(), [asked().id]: changed })}
          />
        )}
      </Each>
      <Buttons>
        <Button
          variant="ghost"
          label={t("decide.skip")}
          disabled={props.disabled}
          // Whatever a reply leaves out is skipped, so it names only the first.
          onPress={() => props.onReply([{ decisionId: props.request.decisions[0].id }])}
        />
        <Button
          variant="primary"
          label={t("decide.answer")}
          disabled={props.disabled || given().length === 0}
          onPress={() => props.onReply(given())}
        />
      </Buttons>
    </>
  );
}

/** One question with the answers it offers, and room for another. */
function Question(props: { asked: Asked; draft: Draft; disabled: boolean; onChange: (draft: Draft) => void }) {
  const items = () =>
    props.asked.options.map(({ label, description }) => ({
      value: label,
      label,
      ...(description === "" ? {} : { description }),
    }));
  const hint = () => t(props.asked.options.length > 0 ? "decide.own_words" : "decide.your_answer");
  return (
    <View class="gap-2">
      <Text role="label">{props.asked.text}</Text>
      <If when={items().length > 0}>
        <If
          when={props.asked.multiple}
          else={
            <RadioGroup
              accessibilityLabel={props.asked.text}
              items={items()}
              value={props.draft.selected[0] ?? ""}
              disabled={props.disabled}
              // It takes one answer: an option, or the person's own words.
              onChange={({ value }) => props.onChange({ selected: [value], words: "" })}
            />
          }
        >
          <CheckboxGroup
            accessibilityLabel={props.asked.text}
            items={items()}
            value={props.draft.selected}
            disabled={props.disabled}
            onChange={({ value }) => props.onChange({ ...props.draft, selected: value })}
          />
        </If>
      </If>
      <Textarea
        accessibilityLabel={`${props.asked.text} ${hint()}`}
        placeholder={hint()}
        disabled={props.disabled}
        value={props.draft.words}
        onChange={({ value: words }) =>
          props.onChange({ selected: props.asked.multiple || words === "" ? props.draft.selected : [], words })
        }
      />
    </View>
  );
}

function Buttons(props: { children: JSX.Element }) {
  return <View class="flex-row flex-wrap justify-end gap-2">{props.children}</View>;
}
