// What one host has: its spaces and tasks, as they are now.

import { cleanup, View } from "nsh";
import { t } from "nsh/i18n";
import { Text } from "xshell-ui";

import { follow } from "../connection/follow";
import type { Connection } from "../connection/index";
import { inWords } from "../connection/trouble";
import { SpaceList } from "../spaces/SpaceList";
import { TaskList } from "../tasks/TaskList";

type OverviewProps = {
  host: Connection;
  /** Why nothing new comes is said elsewhere. */
  quiet?: boolean;
};

export function Overview(props: OverviewProps) {
  const { spaces, tasks, trouble, stop } = follow(props.host);
  cleanup(stop);
  return (
    <View class="gap-6">
      <If when={trouble() !== undefined && !props.quiet}>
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
