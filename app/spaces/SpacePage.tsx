// A space: what was said in it, what its lead is doing, and a place to say something.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import { cleanup, computed, effect, type InputRef, List, type ListRef, platform, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Icon, IconButton, ListRow, Skeleton, Spinner, Text } from "xshell-ui";

import { nowInWords } from "../activity/steps";
import { DraftCard } from "../bots/DraftCard";
import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { openBeside } from "../home/beside";
import { PANEL } from "../home/icons";
import { Page } from "../home/Page";
import { openedSpace, pages } from "../home/places";
import { COLUMN } from "../home/room";
import { Decisions } from "../tasks/Decisions";
import { TaskCard } from "../tasks/TaskCard";
import { needsYou, title, waitingIn } from "../tasks/TaskList";
import { Composer } from "./Composer";
import { converse, type Line } from "./conversation";
import { setDraft, toWriteIn, written } from "./drafts";
import { Greeting } from "./Greeting";
import { Handoff } from "./Handoff";
import { Said } from "./Said";
import { leadName, nameIn } from "./SpaceList";
import { hasSomething } from "./SpaceOverview";

/** What the lead is saying, as the last of the lines. */
const GROWING = "growing";

type SpacePageProps = { followed: Followed; id: string; onBack?: () => void; onAbout: () => void };

export function SpacePage(props: SpacePageProps) {
  // Both stay the same for as long as the page is there.
  const { followed, id } = props;
  const talk = converse(followed, id);
  cleanup(talk.stop);
  let list: ListRef | undefined;
  let input: InputRef | undefined;

  const taskOf = (taskId: string) => followed.tasks().find((task) => task.id === taskId);
  const lines = computed<(Line & { growing?: boolean })[]>(() => {
    // A task is known a moment before or after the line that stands for it.
    const said = (talk.lines() ?? []).filter(({ task }) => task === undefined || taskOf(task) !== undefined);
    const { working, saying } = followed.work(id);
    // While it waits for an answer it has nothing to say, and the question is what the person should see.
    if (!working || (saying === "" && waitingIn(followed.tasks(), id) > 0)) return said;
    const from = leadName(followed, id);
    return [
      ...said,
      { id: GROWING, mine: false, from, text: saying, files: [], settled: [], state: "said", growing: true },
    ];
  });
  const titleOf = (other: string) => nameIn(followed, other) || t("spaces.untitled");
  /** Who said it, and where from or to when it passed between Spaces. */
  const who = ({ from, between, task, handoff, draft }: Line) => {
    if ([task, handoff, draft].some((one) => one !== undefined)) return "";
    if (between === undefined) return from;
    if (between.toSpaceId === id) return t("talk.from_space", { who: from, space: titleOf(between.fromSpaceId) });
    return t("talk.to_space", { who: from, space: titleOf(between.toSpaceId) });
  };
  /** Whether the one before says already who it is from. */
  const isFollowUp = (at: number) => {
    const [before, line] = [lines()[at - 1], lines()[at]];
    return before !== undefined && line !== undefined && !before.mine && !line.mine && who(before) === who(line);
  };
  /** The handoffs that the person has opened, by the ids of their lines. */
  const opened = signal<ReadonlySet<string>>(new Set());
  const toggle = (line: string) => {
    const now = new Set(opened());
    if (!now.delete(line)) now.add(line);
    opened.set(now);
  };
  const toEnd = () => list?.scrollToEnd({ animated: true });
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
        <Status followed={followed} id={id} trouble={talk.trouble()} isEmpty={isEmpty()} onDecide={toEnd} />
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
                    <If
                      when={taskOf(line().task ?? "")}
                      else={
                        <If
                          when={line().handoff}
                          else={
                            <If
                              when={line().draft}
                              else={
                                <Said
                                  line={line()}
                                  who={isFollowUp(index()) ? "" : who(line())}
                                  onAgain={() => void talk.sayAgain(line())}
                                  onOpen={(url) => pages.push({ name: "deliverable", url })}
                                />
                              }
                            >
                              {(draft) => <DraftCard followed={followed} draft={draft()} />}
                            </If>
                          }
                        >
                          {(handoff) => (
                            <Handoff
                              line={line()}
                              handoff={handoff()}
                              open={opened().has(line().id)}
                              onToggle={() => toggle(line().id)}
                            />
                          )}
                        </If>
                      }
                    >
                      {(task) => <TaskCard followed={followed} task={task()} />}
                    </If>
                  </View>
                )}
              </List>
            </View>
          </If>
        </If>
        <Composer
          draft={id}
          label={t("talk.message")}
          disabled={followed.trouble() !== undefined}
          inputRef={(ref) => (input = ref)}
          onSay={(text) => (void talk.say(text), toEnd())}
        />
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

type StatusProps = {
  followed: Followed;
  id: string;
  trouble: unknown;
  isEmpty: boolean;
  /** Brings the person to what waits for them. */
  onDecide: () => void;
};

interface Now {
  text: string;
  tone: "muted" | "warning" | "destructive";
  busy?: boolean;
  /** Something waits for the person, and the way is there. Otherwise it goes to all that was done. */
  waits?: boolean;
}

/** What the lead is doing, or what is wrong, in one line. Nothing before anything was said. */
function Status(props: StatusProps) {
  const now = computed<Now | undefined>(() => {
    const { followed, id, trouble } = props;
    // Why the whole computer can't be reached is said above, on every page.
    if (followed.trouble() !== undefined) return undefined;
    if (trouble !== undefined) return { text: inWords(trouble), tone: "destructive" };
    const tasks = tasksIn(followed, id);
    if (tasks.some(({ status }) => needsYou(status?.state))) {
      return { text: t("talk.needs_you"), tone: "warning", waits: true };
    }
    const { working, step, failure } = followed.work(id);
    if (working) return { text: step ? nowInWords(step) : t("talk.working"), tone: "muted", busy: true };
    const handed = tasks.find(({ status }) => status?.state === TaskState.WORKING);
    if (handed) return { text: t("talk.working_on", { task: title(handed) }), tone: "muted", busy: true };
    if (failure !== "") return { text: t("talk.broke_off", { why: failure }), tone: "destructive" };
    return props.isEmpty ? undefined : { text: t("talk.idle", { who: leadName(followed, id) }), tone: "muted" };
  });
  const open = () => (now()?.waits ? props.onDecide() : openBeside({ name: "activity", id: props.id }));
  return (
    <View accessibilityLiveRegion="polite">
      <If when={now()}>
        {(said) => (
          <View class="border-border border-b px-2">
            <View class={COLUMN}>
              <ListRow
                title={said().text}
                accessibilityLabel={said().waits ? said().text : t("talk.status", { now: said().text })}
                leading={said().busy ? <Spinner size={12} tone="muted" /> : undefined}
                trailing={<Icon name={said().waits ? "chevron-down" : "chevron-right"} size={16} tone="muted" />}
                onPress={open}
              >
                <Text testID="status" role="caption" tone={said().tone} numberOfLines={2}>
                  {said().text}
                </Text>
              </ListRow>
            </View>
          </View>
        )}
      </If>
    </View>
  );
}
