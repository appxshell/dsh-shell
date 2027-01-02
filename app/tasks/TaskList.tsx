import { type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import { TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Badge, type BadgeProps, Card, ListGroup, ListRow, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { spaceName } from "../spaces/SpaceList";
import { Decisions } from "./Decisions";

/** What waits for the person comes first, then what is under way, then the rest; in each, the last changed first. */
export function inOrder(tasks: Task[]): Task[] {
  const rank = ({ status }: Task) => {
    if (needsYou(status?.state)) return 0;
    return status?.state === TaskState.WORKING ? 1 : 2;
  };
  const changed = ({ status }: Task) => (status?.timestamp === undefined ? 0 : timestampMs(status.timestamp));
  return tasks.toSorted((one, other) => rank(one) - rank(other) || changed(other) - changed(one));
}

export const needsYou = (state: TaskState | undefined) =>
  state === TaskState.INPUT_REQUIRED || state === TaskState.AUTH_REQUIRED;

function badge(state: TaskState | undefined): Pick<BadgeProps, "label" | "tone"> {
  if (needsYou(state)) return { label: t("tasks.needs_you"), tone: "warning" };
  switch (state) {
    case TaskState.COMPLETED:
      return { label: t("tasks.completed"), tone: "success" };
    case TaskState.FAILED:
      return { label: t("tasks.failed"), tone: "destructive" };
    case TaskState.CANCELED:
      return { label: t("tasks.canceled"), tone: "neutral" };
    case TaskState.REJECTED:
      return { label: t("tasks.rejected"), tone: "neutral" };
    case TaskState.WORKING:
    case TaskState.SUBMITTED:
    case TaskState.UNSPECIFIED:
    case undefined:
      return { label: t("tasks.working"), tone: "info" };
  }
}

export function title(task: Task): string {
  return fromJson(TaskDetailsSchema, task.metadata?.["dsh.task"] ?? {}, { ignoreUnknownFields: true }).title;
}

export function TaskList(props: { followed: Followed }) {
  const { tasks, spaces } = props.followed;
  const place = (task: Task) => {
    const space = spaces()?.find(({ id }) => id === task.contextId);
    return space === undefined ? undefined : spaceName(space);
  };
  return (
    <If when={tasks().length > 0} else={<Text tone="muted">{t("tasks.none")}</Text>}>
      <Card>
        <ListGroup accessibilityLabel={t("tasks.title")}>
          <Each of={inOrder(tasks())} key={(task) => task.id}>
            {(task) => (
              <View>
                <ListRow
                  title={title(task())}
                  subtitle={place(task())}
                  trailing={<Badge {...badge(task().status?.state)} />}
                />
                <Decisions followed={props.followed} tasks={[task()]} />
              </View>
            )}
          </Each>
        </ListGroup>
      </Card>
    </If>
  );
}
