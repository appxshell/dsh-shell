// Everything that is being done for the person: what waits for them, what is under way, and, folded, what has ended. And
// what is done at set times.

import type { Task } from "@appxshell/dsh-protocol/a2a";
import { computed, Scroll, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Collapsible, SegmentedControl, Select, Skeleton, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Nothing } from "../home/Nothing";
import { Page } from "../home/Page";
import { pages, speakIn } from "../home/places";
import { COLUMN } from "../home/room";
import { Scheduled } from "../schedules/Scheduled";
import { DEFAULT_SPACE, spaceName } from "../spaces/SpaceList";
import { hasEnded, needsYou, TaskList, waitingIn } from "./TaskList";

const EVERY = "";

export function TasksPage(props: { followed: Followed }) {
  const { tasks, spaces, schedules } = props.followed;
  const only = signal<"all" | "waiting" | "scheduled">("all");
  const space = signal(EVERY);
  const shown = computed(() => tasks().filter(({ contextId }) => space() === EVERY || contextId === space()));
  const waiting = () => shown().filter(({ status }) => needsYou(status?.state));
  const ended = () => shown().filter(hasEnded);
  const underWay = () => shown().filter((task) => !needsYou(task.status?.state) && !hasEnded(task));
  /** Only a space that there is something of can be picked. */
  const places = () => {
    const there = new Set([...tasks().map(({ contextId }) => contextId), ...schedules().map(({ spaceId }) => spaceId)]);
    const items = (spaces() ?? []).filter(({ id }) => there.has(id));
    return [
      { value: EVERY, label: t("deliverables.every_space") },
      ...items.map((one) => ({ value: one.id, label: spaceName(one) })),
    ];
  };
  const views = () => [
    { value: "all" as const, label: t("tasks.all") },
    { value: "waiting" as const, label: t("tasks.needs_you_count", { count: String(waitingIn(tasks())) }) },
    { value: "scheduled" as const, label: t("schedules.title") },
  ];
  return (
    <Page testID="tasks" title={t("tasks.title")}>
      <If when={spaces() !== undefined} else={<Skeleton lines={3} class="m-4" />}>
        <If
          when={tasks().length > 0 || schedules().length > 0}
          else={
            <Nothing title={t("tasks.none")} text={t("tasks.none_means")}>
              <Button variant="primary" label={t("tasks.ask")} onPress={() => speakIn(DEFAULT_SPACE, "")} />
              <Button variant="ghost" label={t("schedules.add")} onPress={() => pages.push({ name: "schedule" })} />
            </Nothing>
          }
        >
          <Scroll class="flex-1" keyboardShouldPersistTaps="handled">
            <View class={COLUMN + " gap-5 p-4"}>
              <View class="flex-row flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  testID="view"
                  accessibilityLabel={t("tasks.which")}
                  items={views()}
                  value={only()}
                  onChange={({ value }) => only.set(value)}
                />
                <If when={places().length > 2}>
                  <View class="w-44">
                    <Select
                      accessibilityLabel={t("deliverables.by_space")}
                      items={places()}
                      value={space()}
                      onChange={({ value }) => space.set(value ?? EVERY)}
                    />
                  </View>
                </If>
              </View>
              <If
                when={only() === "scheduled"}
                else={<Group followed={props.followed} title={t("tasks.needs_you")} tasks={waiting()} />}
              >
                <Scheduled followed={props.followed} spaceId={space() === EVERY ? undefined : space()} />
              </If>
              <If when={only() === "all"}>
                <Group followed={props.followed} title={t("tasks.working")} tasks={underWay()} />
                <If when={ended().length > 0}>
                  <Collapsible
                    title={t("tasks.ended", { count: String(ended().length) })}
                    // There is nothing else to see then.
                    defaultOpen={waiting().length + underWay().length === 0}
                  >
                    <TaskList followed={props.followed} label={t("tasks.completed")} tasks={ended()} />
                  </Collapsible>
                </If>
              </If>
              <If when={only() !== "scheduled" && (only() === "waiting" ? waiting() : shown()).length === 0}>
                <Text tone="muted" class="p-4 text-center">
                  {t("tasks.none_waiting")}
                </Text>
              </If>
            </View>
          </Scroll>
        </If>
      </If>
    </Page>
  );
}

function Group(props: { followed: Followed; title: string; tasks: Task[] }) {
  return (
    <If when={props.tasks.length > 0}>
      <View class="gap-2">
        <Text role="label" headingLevel={2}>
          {props.title}
        </Text>
        <TaskList followed={props.followed} label={props.title} tasks={props.tasks} />
      </View>
    </If>
  );
}
