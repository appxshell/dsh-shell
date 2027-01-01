// What one server has: its spaces and tasks, as they are now.

import { cleanup, View } from "nsh";
import { t } from "nsh/i18n";
import { Text } from "xshell-ui";

import { follow } from "../connection/follow";
import type { Connection } from "../connection/index";
import { inWords } from "../connection/trouble";
import { SpaceList } from "../spaces/SpaceList";
import { TaskList } from "../tasks/TaskList";

export function Overview(props: { server: Connection }) {
  const { spaces, tasks, trouble, stop } = follow(props.server);
  cleanup(stop);
  return (
    <View class="gap-6">
      <If when={trouble() !== undefined}>
        <View accessibilityLiveRegion="polite">
          <Text testID="trouble" tone="destructive">
            {inWords(trouble())}
          </Text>
        </View>
      </If>
      <If when={spaces() !== undefined}>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("spaces.title")}
          </Text>
          <SpaceList spaces={spaces() ?? []} />
        </View>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("tasks.title")}
          </Text>
          <TaskList tasks={tasks()} spaces={spaces() ?? []} />
        </View>
      </If>
    </View>
  );
}
