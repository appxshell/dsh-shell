// All that is done for the person at set times, in every space or in one: what goes on, and, folded, what is over.

import { View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Collapsible, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { pages } from "../home/places";
import { isPutAway } from "../spaces/SpaceList";
import { ScheduleList } from "./ScheduleList";
import { State } from "./timing";

/** `spaceId` is the space that only shows, if it is one. */
export function Scheduled(props: { followed: Followed; spaceId?: string }) {
  /** A space that is put away does nothing, and what it did at set times waits there. */
  const all = () =>
    props.followed
      .schedules()
      .filter(({ spaceId }) => props.spaceId === undefined || spaceId === props.spaceId)
      .filter(({ spaceId }) => !isPutAway(props.followed, spaceId));
  const ended = () => all().filter(({ state }) => state === State.ENDED);
  const others = () => all().filter(({ state }) => state !== State.ENDED);
  return (
    <View testID="scheduled" class="gap-5">
      <If when={others().length > 0} else={<Text tone="muted">{t("schedules.none")}</Text>}>
        <ScheduleList followed={props.followed} schedules={others()} label={t("schedules.title")} places />
      </If>
      <View class="flex-row">
        <Button
          label={t("schedules.add")}
          disabled={props.followed.trouble() !== undefined}
          onPress={() => pages.push({ name: "schedule", spaceId: props.spaceId })}
        />
      </View>
      <If when={ended().length > 0}>
        <Collapsible title={t("schedules.ended", { count: String(ended().length) })}>
          <ScheduleList followed={props.followed} schedules={ended()} label={t("schedules.over")} places />
        </Collapsible>
      </If>
    </View>
  );
}
