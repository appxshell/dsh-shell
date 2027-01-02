// A space: what was said in it, what its lead is doing, and a place to say something.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import type { Space } from "@appxshell/dsh-protocol/dsh";
import { cleanup, computed, keyboardFrame, List, type ListRef, safeAreaInsets, signal, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { Button, Panel, Skeleton, Spinner, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { PageHeader } from "../home/PageHeader";
import { pages } from "../home/stack";
import { Decisions } from "../tasks/Decisions";
import { needsYou, title } from "../tasks/TaskList";
import { converse, type Line, SUPERAGENT } from "./conversation";
import { Said } from "./Said";
import { DEFAULT_SPACE, spaceName } from "./SpaceList";

/** What the lead is saying, as the last of the lines. */
const GROWING = "growing";

export function SpacePage(props: { followed: Followed; id: string; draft?: string; onBack: () => void }) {
  // Both stay the same for as long as the page is there.
  const { followed, id } = props;
  const talk = converse(followed, id);
  cleanup(talk.stop);
  const draft = signal(props.draft ?? "");
  const insets = safeAreaInsets();
  let list: ListRef | undefined;

  const space = computed<Space | undefined>(() => followed.spaces()?.find((one) => one.id === id));
  const name = () => {
    const now = space();
    return now === undefined ? "" : spaceName(now);
  };
  const lines = computed<(Line & { growing?: boolean })[]>(() => {
    const said = talk.lines() ?? [];
    const { saying } = followed.work(id);
    if (saying === "") return said;
    const own = said.findLast(({ mine, between }) => !mine && between?.toSpaceId !== id);
    const from = id === DEFAULT_SPACE ? SUPERAGENT : (own?.from ?? "");
    return [
      ...said,
      { id: GROWING, mine: false, from, text: saying, files: [], settled: [], state: "said", growing: true },
    ];
  });
  const titleOf = (other: string) => {
    const found = followed.spaces()?.find((one) => one.id === other);
    return found === undefined ? t("spaces.untitled") : spaceName(found);
  };
  /** Who said it, and where from or to when it passed between Spaces. */
  const who = ({ from, between }: Line) => {
    if (between === undefined) return from;
    if (between.toSpaceId === id) return t("talk.from_space", { who: from, space: titleOf(between.fromSpaceId) });
    return t("talk.to_space", { who: from, space: titleOf(between.toSpaceId) });
  };
  /** What the panel keeps clear of, unless the keyboard covers it. */
  const homeIndicator = () => (keyboardFrame().height > 0 ? 0 : insets().bottom);
  const canSay = () => followed.trouble() === undefined && draft().trim() !== "";
  const say = () => {
    if (!canSay()) return;
    void talk.say(draft().trim());
    draft.set("");
    list?.scrollToEnd({ animated: true });
  };
  const settings = () =>
    id === DEFAULT_SPACE ? undefined : (
      <Button
        variant="ghost"
        label={t("contents.open")}
        onPress={() => pages.push({ name: "contents", followed, id })}
      />
    );
  return (
    <NavPage
      title={name()}
      header={<PageHeader title={name()} onBack={props.onBack} trailing={settings()} />}
      headerRight={settings()}
    >
      <View testID="space" class="bg-background flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
        <Status followed={followed} id={id} trouble={talk.trouble()} />
        <If when={talk.lines() !== undefined} else={<Skeleton lines={3} class="m-4" />}>
          <View class="flex-1" selectable>
            <List
              ref={(ref) => (list = ref)}
              class="flex-1"
              contentClass="gap-2 p-4"
              each={lines()}
              keyExtractor={(line) => line.id}
              estimatedItemSize={56}
              alignment="bottom"
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              onLoadMoreAtStart={() => void talk.readEarlier()}
              footer={
                <View class="gap-2">
                  <Decisions followed={followed} tasks={tasksIn(followed, id)} />
                </View>
              }
              empty={<Empty onPick={(text) => draft.set(text)} />}
            >
              {(line) => (
                <Said
                  line={line()}
                  who={who(line())}
                  onAgain={() => void talk.sayAgain(line())}
                  onOpen={(url) => pages.push({ name: "deliverable", followed, url })}
                />
              )}
            </List>
          </View>
        </If>
        <Panel edge="bottom">
          <View class="flex-row items-end gap-2 px-4 pt-3" style={{ paddingBottom: 12 + homeIndicator() }}>
            <Textarea
              testID="draft"
              class="flex-1"
              accessibilityLabel={t("talk.message")}
              placeholder={t("talk.message")}
              submitBehavior="submit"
              returnKeyType="send"
              disabled={followed.trouble() !== undefined}
              value={draft()}
              onChange={({ value }) => draft.set(value)}
              onSubmit={say}
            />
            <Button variant="primary" label={t("talk.send")} disabled={!canSay()} onPress={say} />
          </View>
        </Panel>
      </View>
    </NavPage>
  );
}

const tasksIn = ({ tasks }: Followed, spaceId: string) => tasks().filter(({ contextId }) => contextId === spaceId);

/** What is going on, or wrong, in one line. Nothing when nothing is. */
function Status(props: { followed: Followed; id: string; trouble: unknown }) {
  const now = computed<{ text: string; tone: "muted" | "warning" | "destructive"; busy?: boolean } | undefined>(() => {
    const trouble = props.followed.trouble() ?? props.trouble;
    if (trouble !== undefined) return { text: inWords(trouble), tone: "destructive" };
    const tasks = tasksIn(props.followed, props.id);
    if (tasks.some(({ status }) => needsYou(status?.state))) return { text: t("talk.needs_you"), tone: "warning" };
    const { working, failure } = props.followed.work(props.id);
    if (working) return { text: t("talk.working"), tone: "muted", busy: true };
    const handed = tasks.find(({ status }) => status?.state === TaskState.WORKING);
    if (handed) return { text: t("talk.working_on", { task: title(handed) }), tone: "muted", busy: true };
    return failure === "" ? undefined : { text: t("talk.broke_off", { why: failure }), tone: "destructive" };
  });
  return (
    <View accessibilityLiveRegion="polite">
      <If when={now()}>
        {(said) => (
          <View class="flex-row items-center gap-2 px-4 pt-3">
            <If when={said().busy}>
              <Spinner size={12} tone="muted" />
            </If>
            <Text testID="status" role="caption" tone={said().tone} class="flex-1">
              {said().text}
            </Text>
          </View>
        )}
      </If>
    </View>
  );
}

function Empty(props: { onPick: (text: string) => void }) {
  return (
    <View class="items-center gap-3 p-6">
      <Text tone="muted" class="text-center">
        {t("talk.empty")}
      </Text>
      <Button label={t("talk.example")} onPress={() => props.onPick(t("talk.example"))} />
    </View>
  );
}
