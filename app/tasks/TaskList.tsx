import { type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import { TaskDetailsSchema } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Badge, type BadgeProps, Card, ListGroup, ListRow } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inLocalTime } from "../deliverables/time";
import { openSpace } from "../home/places";
import { nameIn } from "../spaces/SpaceList";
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

/** Whether it waits for the person. */
export const needsYou = (state: TaskState | undefined) =>
  state === TaskState.INPUT_REQUIRED || state === TaskState.AUTH_REQUIRED;

export const hasEnded = ({ status }: Task) => status !== undefined && ENDED.has(status.state);
const ENDED = new Set([TaskState.COMPLETED, TaskState.FAILED, TaskState.CANCELED, TaskState.REJECTED]);

/** Its state, as a badge. */
export function badge(state: TaskState | undefined): Pick<BadgeProps, "label" | "tone"> {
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

/** How many of them wait for the person, in one space or in all. */
export const waitingIn = (tasks: Task[], spaceId?: string) =>
  tasks.filter(({ contextId, status }) => needsYou(status?.state) && (spaceId === undefined || contextId === spaceId))
    .length;

/** Each opens the space that it is from, and has what it waits for under it. */
export function TaskList(props: { followed: Followed; tasks: Task[]; label: string }) {
  const about = ({ contextId, status }: Task) =>
    [nameIn(props.followed, contextId), ...(status?.timestamp ? [inLocalTime(timestampMs(status.timestamp))] : [])]
      .filter((part) => part !== "")
      .join(" · ");
  return (
    <Card>
      <ListGroup accessibilityLabel={props.label}>
        <Each of={inOrder(props.tasks)} key={(task) => task.id}>
          {(task) => (
            <View>
              <ListRow
                title={title(task())}
                subtitle={about(task())}
                trailing={<Badge {...badge(task().status?.state)} />}
                onPress={() => openSpace(task().contextId)}
              />
              <If when={needsYou(task().status?.state)}>
                <View class="gap-2 px-2 pt-1 pb-2">
                  <Decisions followed={props.followed} tasks={[task()]} />
                </View>
              </If>
            </View>
          )}
        </Each>
      </ListGroup>
    </Card>
  );
}
