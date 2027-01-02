// What one host has: its spaces, its tasks and what they came to, as they are now.

import { cleanup, computed, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Text } from "xshell-ui";

import { follow } from "../connection/follow";
import type { Connection } from "../connection/index";
import { inWords } from "../connection/trouble";
import { DeliverableList, FileRow } from "../deliverables/DeliverableList";
import { deliverablesOf } from "../deliverables/deliverables";
import { SpaceList } from "../spaces/SpaceList";
import { TaskList } from "../tasks/TaskList";
import { pages } from "./stack";

/** How many of the deliverables show before the person asks for all. */
const NEWEST = 3;

type OverviewProps = {
  host: Connection;
  /** Why nothing new comes is said elsewhere. */
  quiet?: boolean;
};

export function Overview(props: OverviewProps) {
  const followed = follow(props.host);
  const { spaces, trouble } = followed;
  cleanup(followed.stop);
  const deliverables = computed(() => deliverablesOf(followed.tasks()));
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
          <SpaceList spaces={spaces() ?? []} onOpen={({ id }) => pages.push({ name: "space", followed, id })} />
          <View class="flex-row">
            <Button
              label={t("new.title")}
              disabled={trouble() !== undefined}
              onPress={() => pages.push({ name: "new-space", followed })}
            />
          </View>
        </View>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("tasks.title")}
          </Text>
          <TaskList followed={followed} />
        </View>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("deliverables.title")}
          </Text>
          <If when={deliverables().length > 0} else={<Text tone="muted">{t("deliverables.none")}</Text>}>
            <DeliverableList followed={followed} deliverables={deliverables().slice(0, NEWEST)}>
              <If when={deliverables().length > NEWEST}>
                <FileRow
                  title={t("deliverables.all", { count: String(deliverables().length) })}
                  onPress={() => pages.push({ name: "deliverables", followed })}
                />
              </If>
            </DeliverableList>
          </If>
        </View>
      </If>
    </View>
  );
}
