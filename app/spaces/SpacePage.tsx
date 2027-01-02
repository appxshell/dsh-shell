// A space: what was said in it, what its lead is doing, and a place to say something.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import { cleanup, computed, effect, type InputRef, List, type ListRef, platform, safeAreaInsets, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Icon, IconButton, Panel, Skeleton, Spinner, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { PANEL } from "../home/icons";
import { Page } from "../home/Page";
import { openedSpace, pages } from "../home/places";
import { COLUMN, footInset } from "../home/room";
import { Decisions } from "../tasks/Decisions";
import { needsYou, title, waitingIn } from "../tasks/TaskList";
import { converse, type Line, SUPERAGENT } from "./conversation";
import { draftOf, setDraft, toWriteIn, written } from "./drafts";
import { Greeting } from "./Greeting";
import { Said } from "./Said";
import { DEFAULT_SPACE, nameIn } from "./SpaceList";
import { hasSomething } from "./SpaceOverview";

/** What the lead is saying, as the last of the lines. */
const GROWING = "growing";

type SpacePageProps = { followed: Followed; id: string; onBack?: () => void; onAbout: () => void };

export function SpacePage(props: SpacePageProps) {
  // Both stay the same for as long as the page is there.
  const { followed, id } = props;
  const talk = converse(followed, id);
  cleanup(talk.stop);
  const insets = safeAreaInsets();
  let list: ListRef | undefined;
  let input: InputRef | undefined;

  const lines = computed<(Line & { growing?: boolean })[]>(() => {
    const said = talk.lines() ?? [];
    const { working, saying } = followed.work(id);
    // While it waits for an answer it has nothing to say, and the question is what the person should see.
    if (!working || (saying === "" && waitingIn(followed.tasks(), id) > 0)) return said;
    const own = said.findLast(({ mine, between }) => !mine && between?.toSpaceId !== id);
    const from = id === DEFAULT_SPACE ? SUPERAGENT : (own?.from ?? "");
    return [
      ...said,
      { id: GROWING, mine: false, from, text: saying, files: [], settled: [], state: "said", growing: true },
    ];
  });
  const titleOf = (other: string) => nameIn(followed, other) || t("spaces.untitled");
  /** Who said it, and where from or to when it passed between Spaces. */
  const who = ({ from, between }: Line) => {
    if (between === undefined) return from;
    if (between.toSpaceId === id) return t("talk.from_space", { who: from, space: titleOf(between.fromSpaceId) });
    return t("talk.to_space", { who: from, space: titleOf(between.toSpaceId) });
  };
  /** Whether the one before says already who it is from. */
  const isFollowUp = (at: number) => {
    const [before, line] = [lines()[at - 1], lines()[at]];
    return before !== undefined && line !== undefined && !before.mine && !line.mine && who(before) === who(line);
  };
  const draft = () => draftOf(id);
  const canSay = () => followed.trouble() === undefined && draft().trim() !== "";
  const say = () => {
    if (!canSay()) return;
    void talk.say(draft().trim());
    setDraft(id, "");
    list?.scrollToEnd({ animated: true });
  };
  /** Nothing was said, and nothing waits either. */
  const isEmpty = () => talk.lines()?.length === 0 && lines().length === 0 && tasksIn(followed, id).length === 0;

  const isOpen = computed(() => openedSpace() === id);
  effect(() => {
    // On a phone that would bring up the keyboard, so there only when the person is about to write.
    if (toWriteIn() === id) written();
    else if (!isOpen() || !platform.desktop) return;
    input?.focus();
  });
  return (
    <Page
      testID="space"
      title={nameIn(followed, id)}
      onBack={props.onBack}
      trailing={
        hasSomething(followed, id) ? (
          <IconButton
            variant="ghost"
            accessibilityLabel={t("about_space.title")}
            icon={<Icon paths={PANEL} />}
            onPress={props.onAbout}
          />
        ) : undefined
      }
    >
      <View class="flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
        <Status followed={followed} id={id} trouble={talk.trouble()} />
        <If when={talk.lines() !== undefined} else={<Reading />}>
          <If when={!isEmpty()} else={<Greeting id={id} onPick={(text) => (setDraft(id, text), input?.focus())} />}>
            <View class="flex-1" selectable>
              <List
                ref={(ref) => (list = ref)}
                class="flex-1"
                contentClass="gap-3 p-4"
                each={lines()}
                keyExtractor={(line) => line.id}
                estimatedItemSize={56}
                alignment="bottom"
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                onLoadMoreAtStart={() => void talk.readEarlier()}
                footer={
                  <View class={COLUMN + " gap-3"}>
                    <Decisions followed={followed} tasks={tasksIn(followed, id)} />
                  </View>
                }
              >
                {(line, index) => (
                  <View class={COLUMN}>
                    <Said
                      line={line()}
                      who={isFollowUp(index()) ? "" : who(line())}
                      onAgain={() => void talk.sayAgain(line())}
                      onOpen={(url) => pages.push({ name: "deliverable", url })}
                    />
                  </View>
                )}
              </List>
            </View>
          </If>
        </If>
        <Panel edge="bottom">
          <View class="px-4 pt-3" style={{ paddingBottom: 12 + footInset(insets()) }}>
            <View class={COLUMN + " flex-row items-end gap-2"}>
              <Textarea
                testID="draft"
                class="flex-1"
                inputRef={(ref) => (input = ref)}
                accessibilityLabel={t("talk.message")}
                placeholder={t("talk.message")}
                submitBehavior="submit"
                returnKeyType="send"
                disabled={followed.trouble() !== undefined}
                value={draft()}
                onChange={({ value }) => setDraft(id, value)}
                onSubmit={say}
              />
              <Button variant="primary" label={t("talk.send")} disabled={!canSay()} onPress={say} />
            </View>
          </View>
        </Panel>
      </View>
    </Page>
  );
}

const Reading = () => (
  <View class="flex-1 p-4">
    <View class={COLUMN}>
      <Skeleton lines={3} />
    </View>
  </View>
);

const tasksIn = ({ tasks }: Followed, spaceId: string) => tasks().filter(({ contextId }) => contextId === spaceId);

/** What is going on, or wrong, in one line. Nothing when nothing is. */
function Status(props: { followed: Followed; id: string; trouble: unknown }) {
  const now = computed<{ text: string; tone: "muted" | "warning" | "destructive"; busy?: boolean } | undefined>(() => {
    // Why the whole computer can't be reached is said above, on every page.
    if (props.followed.trouble() !== undefined) return undefined;
    if (props.trouble !== undefined) return { text: inWords(props.trouble), tone: "destructive" };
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
          <View class="px-4 pt-3">
            <View class={COLUMN + " flex-row items-center gap-2"}>
              <If when={said().busy}>
                <Spinner size={12} tone="muted" />
              </If>
              <Text testID="status" role="caption" tone={said().tone} class="flex-1">
                {said().text}
              </Text>
            </View>
          </View>
        )}
      </If>
    </View>
  );
}
