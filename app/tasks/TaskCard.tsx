// A task where it was taken on in its space: what it is, who is on it and how far. It opens the whole story.

import type { Task } from "@appxshell/dsh-protocol/a2a";
import { View } from "nsh";
import { Badge, Card, ListRow } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { openBeside } from "../home/beside";
import { badge, doer, doingNow, title } from "./TaskList";

export function TaskCard(props: { followed: Followed; task: Task }) {
  const about = () =>
    [doer(props.followed, props.task), doingNow(props.followed, props.task)].filter((one) => one !== "").join(" · ");
  return (
    <View testID="task-card" class="w-full items-start">
      <Card class="w-full max-w-4/5">
        <ListRow
          title={title(props.task)}
          subtitle={about()}
          trailing={<Badge {...badge(props.task.status?.state)} />}
          onPress={() => openBeside({ name: "task", id: props.task.id })}
        />
      </Card>
    </View>
  );
}
