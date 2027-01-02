// The whole story of a task: how it was taken on, what passed in it and what it came to, without how whoever does it got
// there. The person can talk to them here, and stop the task.

import { type Task, TaskSchema, TaskState } from "@appxshell/dsh-protocol/a2a";
import { fromJson } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import { computed, effect, Scroll, type ScrollRef, signal, untracked, View } from "nsh";
import { TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { AlertDialog, Badge, Button, Skeleton, Spinner, Text } from "xshell-ui";

import { type Followed, LENIENT } from "../connection/follow";
import { HostError } from "../connection/index";
import { inWords } from "../connection/trouble";
import { inLocalTime } from "../deliverables/time";
import { Page } from "../home/Page";
import { pages, speakIn } from "../home/places";
import { COLUMN } from "../home/room";
import { Composer } from "../spaces/Composer";
import { type Line, lineOf, newLine, send } from "../spaces/conversation";
import { Handoff } from "../spaces/Handoff";
import { MARKDOWN, Said } from "../spaces/Said";
import { DEFAULT_SPACE, nameIn } from "../spaces/SpaceList";
import { costOf } from "../spending/cost";
import { Decisions } from "./Decisions";
import { badge, detailsOf, doer, doingNow, hasEnded, isHandedOut, title } from "./TaskList";

export function TaskPage(props: { followed: Followed; id: string; onBack: () => void }) {
  const { followed } = props;
  /** Another one once the person had its Bot go on after the end, which is a task of its own. */
  const id = signal(props.id);
  const { task, trouble } = read(followed, id);
  /** What the person has said here and the story doesn't have yet. */
  const pending = signal<Line[]>([]);
  let scroll: ScrollRef | undefined;

  const story = computed<Line[]>(() => {
    const { history = [] } = task() ?? {};
    const told = history.map(lineOf);
    const [first] = told;
    // What it began with is the work itself, unless its Bot went on from an earlier one.
    if (first?.handoff?.title === "" && history[0]?.referenceTaskIds.length === 0) {
      first.handoff.title = title(task() as Task);
    }
    const ids = new Set(told.map((line) => line.id));
    return [...told, ...pending().filter((line) => !ids.has(line.id))];
  });
  const put = (line: Line) => pending.set([...pending().filter((one) => one.id !== line.id), line]);
  const say = async (line: Line) => {
    const to = task();
    if (to === undefined) return;
    put({ ...line, state: "sent" });
    const about = hasEnded(to) ? { referenceTaskIds: [to.id] } : { taskId: to.id };
    try {
      await send(followed.host, line, { contextId: to.contextId, ...about });
    } catch {
      put({ ...line, state: "failed" });
    }
  };
  effect(() => {
    const said = new Set(pending().map((line) => line.id));
    const next = followed
      .tasks()
      .find((one) => one.id !== id() && one.history.some(({ messageId }) => said.has(messageId)));
    if (next !== undefined) untracked(() => id.set(next.id));
  });
  return (
    <Page testID="task" title={t("task.title")} onBack={props.onBack}>
      <If when={task()} else={<Unknown trouble={trouble()} />}>
        {(there) => (
          <View class="flex-1" style={{ paddingBottom: "env(keyboard-inset-height)" }}>
            <Scroll ref={(ref) => (scroll = ref)} class="flex-1" keyboardShouldPersistTaps="handled">
              <View class={COLUMN + " gap-4 p-4"}>
                <About followed={followed} task={there()} />
                <Story followed={followed} task={there()} lines={story()} onAgain={(line) => void say(line)} />
                <Decisions followed={followed} tasks={[there()]} />
                <End task={there()} />
              </View>
            </Scroll>
            <If when={isHandedOut(there()) || !hasEnded(there())}>
              <Composer
                draft={`task/${there().id}`}
                label={t(hasEnded(there()) ? "task.go_on" : "task.talk", { who: doer(followed, there()) })}
                disabled={followed.trouble() !== undefined}
                onSay={(text) => (void say(newLine(text)), scroll?.scrollToEnd({ animated: true }))}
              />
            </If>
          </View>
        )}
      </If>
    </Page>
  );
}

/** The list of all tasks leaves out their stories. Whatever changes from then on comes whole. */
function read({ host, tasks, opened }: Followed, id: () => string) {
  const whole = signal<Task | undefined>(undefined);
  const trouble = signal<unknown>(undefined);
  const readAgain = async (taskId: string) => {
    try {
      const answer = await host.call("GetTask", { id: taskId });
      if (id() !== taskId) return;
      whole.set(fromJson(TaskSchema, answer, LENIENT));
      trouble.set(undefined);
    } catch (error) {
      if (id() === taskId) trouble.set(error);
    }
  };
  effect(() => {
    const taskId = id();
    if (opened() > 0) untracked(() => void readAgain(taskId));
  });
  const task = computed(() => {
    const before = whole()?.id === id() ? whole() : undefined;
    const now = tasks().find((one) => one.id === id());
    if (now === undefined || now.history.length > 0 || before === undefined) return now ?? before;
    return { ...now, history: before.history };
  });
  return { task, trouble };
}

function Unknown(props: { trouble: unknown }) {
  const why = () =>
    props.trouble instanceof HostError && props.trouble.name === "TaskNotFoundError"
      ? t("task.gone")
      : inWords(props.trouble);
  return (
    <If when={props.trouble !== undefined} else={<Skeleton lines={4} class="m-4" />}>
      <Text tone="muted" class="p-4 text-center">
        {why()}
      </Text>
    </If>
  );
}

/** Who does it and how far they are, and what the person can do about it. */
function About(props: { followed: Followed; task: Task }) {
  const { followed } = props;
  const asking = signal(false);
  const about = () => {
    const { startedAt, spent } = detailsOf(props.task);
    return [
      doer(followed, props.task),
      nameIn(followed, props.task.contextId),
      startedAt === undefined ? "" : t("task.since", { when: inLocalTime(timestampMs(startedAt)) }),
      spent === undefined ? "" : t("spending.of_task", { cost: costOf(spent) }),
    ]
      .filter((one) => one !== "")
      .join(" · ");
  };
  const stop = async () => {
    try {
      await followed.host.call("CancelTask", { id: props.task.id });
    } catch (error) {
      // It ended while the person was being asked.
      if (error instanceof HostError && error.name === "TaskNotCancelableError") return;
      throw new Error(t("task.not_stopped", { why: inWords(error) }), { cause: error });
    }
  };
  const toSpace = () => {
    const beginning = t("task.about", { task: title(props.task) });
    speakIn(props.task.contextId, beginning);
  };
  return (
    <View class="gap-3">
      <View class="gap-1">
        <Text role="title" headingLevel={2}>
          {title(props.task)}
        </Text>
        <View class="flex-row flex-wrap items-center gap-2">
          <Badge testID="state" {...badge(props.task.status?.state)} />
          <Text role="caption" tone="muted">
            {about()}
          </Text>
        </View>
      </View>
      <If when={doingNow(followed, props.task)}>
        {(now) => (
          <View testID="doing" class="flex-row items-center gap-2" accessibilityLiveRegion="polite">
            <Spinner size={12} tone="muted" />
            <Text role="caption" tone="muted" class="flex-1">
              {now()}
            </Text>
          </View>
        )}
      </If>
      <View class="flex-row flex-wrap gap-2">
        <Button
          label={t(props.task.contextId === DEFAULT_SPACE ? "task.to_chat" : "task.to_space")}
          onPress={toSpace}
        />
        <If when={!hasEnded(props.task)}>
          <Button
            variant="ghost"
            label={t("task.stop")}
            disabled={followed.trouble() !== undefined}
            onPress={() => asking.set(true)}
          />
        </If>
      </View>
      <AlertDialog
        testID="stop-question"
        open={asking()}
        onOpenChange={() => asking.set(false)}
        title={t("task.stop_question")}
        description={t("task.stop_means", { who: doer(followed, props.task) })}
        confirmLabel={t("task.stop")}
        cancelLabel={t("task.keep_going")}
        destructive
        onConfirm={stop}
      />
    </View>
  );
}

type StoryProps = { followed: Followed; task: Task; lines: Line[]; onAgain: (line: Line) => void };

function Story(props: StoryProps) {
  const opened = signal<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => {
    const now = new Set(opened());
    if (!now.delete(id)) now.add(id);
    opened.set(now);
  };
  return (
    <View testID="story" class="gap-3" selectable>
      <Each of={props.lines} key={({ id }) => id}>
        {(line) => (
          <If
            when={line().handoff}
            else={
              <Said
                line={line()}
                who={line().from}
                onAgain={() => props.onAgain(line())}
                onOpen={(url) => pages.push({ name: "deliverable", url })}
              />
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
        )}
      </Each>
    </View>
  );
}

/** What it came to. */
function End(props: { task: Task }) {
  const result = () =>
    props.task.artifacts
      .filter(({ metadata }) => metadata?.["dsh.deliverable"] === undefined)
      .flatMap(({ parts }) => parts)
      .flatMap(({ content }) => (content.case === "text" ? [content.value] : []))
      .join("\n\n");
  /** Of a stopped one the badge says enough. */
  const why = () => {
    const { state, message } = props.task.status ?? {};
    const content = message?.parts[0]?.content;
    return state === TaskState.FAILED && content?.case === "text" ? content.value : "";
  };
  return (
    <>
      <If when={result() !== ""}>
        <View testID="result" class="gap-2" selectable>
          <Text role="label" headingLevel={2}>
            {t(props.task.status?.state === TaskState.COMPLETED ? "task.result" : "task.so_far")}
          </Text>
          <TextView
            class="text-(length:--text-body) leading-(--text-body--line-height)"
            markdown={result()}
            options={MARKDOWN}
            links="open"
          />
        </View>
      </If>
      <If when={why() !== ""}>
        <Text tone="destructive">{t("task.failed", { why: why() })}</Text>
      </If>
    </>
  );
}
