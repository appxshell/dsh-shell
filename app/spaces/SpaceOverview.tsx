// What a space has to show for itself, beside the conversation or on a page of its own: what is being done in it, what it
// came to, what it does at set times, and what the person has put into it.

import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import { Badge, Button, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { FileRow } from "../deliverables/DeliverableList";
import { deliverablesOf } from "../deliverables/deliverables";
import { inLocalTime } from "../deliverables/time";
import { openBeside } from "../home/beside";
import { pages } from "../home/places";
import { ofSpace } from "../memory/memories";
import { ScheduleList } from "../schedules/ScheduleList";
import { State } from "../schedules/timing";
import { badge, inOrder, title } from "../tasks/TaskList";
import { DEFAULT_SPACE, isPutAway, leadName } from "./SpaceList";

/** How many of each show. All of them are on the pages of their own. */
const MOST = 20;

const tasksIn = ({ tasks }: Followed, id: string) => tasks().filter(({ contextId }) => contextId === id);
const madeIn = ({ tasks }: Followed, id: string) => deliverablesOf(tasks()).filter(({ spaceId }) => spaceId === id);

/** The default space has nothing until something was done in it. */
export const hasSomething = (followed: Followed, id: string) =>
  id !== DEFAULT_SPACE ||
  tasksIn(followed, id).length > 0 ||
  followed.schedules().some(({ spaceId }) => spaceId === id);

export function SpaceOverview(props: { followed: Followed; id: string }) {
  const tasks = () => inOrder(tasksIn(props.followed, props.id)).slice(0, MOST);
  const made = () => madeIn(props.followed, props.id).slice(0, MOST);
  const scheduled = () =>
    props.followed.schedules().filter(({ spaceId, state }) => spaceId === props.id && state !== State.ENDED);
  return (
    <Scroll class="flex-1" contentClass="gap-5 px-2 py-4">
      <View class="gap-1">
        <Heading text={t("tasks.title")} />
        <If when={tasks().length > 0} else={<Nothing text={t("about_space.no_tasks")} />}>
          <ListGroup accessibilityLabel={t("tasks.title")}>
            <Each of={tasks()} key={({ id }) => id}>
              {(task) => (
                <ListRow
                  title={title(task())}
                  trailing={<Badge {...badge(task().status?.state)} />}
                  onPress={() => openBeside({ name: "task", id: task().id })}
                />
              )}
            </Each>
          </ListGroup>
        </If>
      </View>
      <View class="gap-1">
        <Heading text={t("deliverables.title")} />
        <If when={made().length > 0} else={<Nothing text={t("deliverables.none")} />}>
          <ListGroup accessibilityLabel={t("deliverables.title")}>
            <Each of={made()} key={({ id }) => id}>
              {(one) => (
                <FileRow
                  title={one().versions[0].name}
                  subtitle={inLocalTime(one().versions[0].deliveredAt)}
                  onPress={() => pages.push({ name: "deliverable", url: one().versions[0].url })}
                />
              )}
            </Each>
          </ListGroup>
        </If>
      </View>
      <If when={!isPutAway(props.followed, props.id)}>
        <View class="items-start gap-1">
          <Heading text={t("schedules.title")} />
          <If when={scheduled().length > 0} else={<Nothing text={t("schedules.none_here")} />}>
            <View class="self-stretch">
              <ScheduleList followed={props.followed} schedules={scheduled()} label={t("schedules.title")} bare />
            </View>
          </If>
          <Button
            variant="ghost"
            label={t("schedules.add")}
            disabled={props.followed.trouble() !== undefined}
            onPress={() => pages.push({ name: "schedule", spaceId: props.id })}
          />
        </View>
      </If>
      <ListGroup>
        <ListRow
          title={t("activity.open")}
          subtitle={t("activity.open_means", { who: leadName(props.followed, props.id) })}
          trailing={<Icon name="chevron-right" tone="muted" />}
          onPress={() => openBeside({ name: "activity", id: props.id })}
        />
        <If when={props.id !== DEFAULT_SPACE}>
          <ListRow
            title={t("memory.notes")}
            subtitle={t("memory.notes_mean")}
            trailing={<Icon name="chevron-right" tone="muted" />}
            onPress={() => pages.push({ name: "memory", card: ofSpace(props.id) })}
          />
          <ListRow
            title={t("contents.open")}
            subtitle={t("contents.open_means")}
            trailing={<Icon name="chevron-right" tone="muted" />}
            onPress={() => pages.push({ name: "contents", id: props.id })}
          />
        </If>
      </ListGroup>
    </Scroll>
  );
}

const Heading = (props: { text: string }) => (
  <Text role="label" headingLevel={2} class="px-3">
    {props.text}
  </Text>
);

const Nothing = (props: { text: string }) => (
  <Text role="detail" tone="muted" class="px-3">
    {props.text}
  </Text>
);
