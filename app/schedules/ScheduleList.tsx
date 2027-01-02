// What is done at set times: when each is due, and a switch to stop it for now.

import type { Schedule } from "@appxshell/dsh-protocol/dsh";
import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Card, ListGroup, ListRow, Switch, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { pages } from "../home/places";
import { nameIn } from "../spaces/SpaceList";
import { change } from "./schedules";
import { next, State, when } from "./timing";

type ScheduleListProps = {
  followed: Followed;
  schedules: Schedule[];
  label: string;
  /** Says of each which space it is for. */
  places?: boolean;
  /** Without a card around it, where there is one already. */
  bare?: boolean;
};

export function ScheduleList(props: ScheduleListProps) {
  const failure = signal("");
  const pause = async ({ id: scheduleId }: Schedule, paused: boolean) => {
    failure.set("");
    try {
      await change(props.followed.host, { scheduleId, paused });
    } catch (error) {
      failure.set(inWords(error));
    }
  };
  const about = (schedule: Schedule) =>
    [
      when(schedule.timing),
      next(schedule),
      ...(props.places === true ? [nameIn(props.followed, schedule.spaceId)] : []),
    ]
      .filter((part) => part !== "")
      .join(" · ");
  const Rows = () => (
    <ListGroup accessibilityLabel={props.label}>
      <Each of={props.schedules} key={({ id }) => id}>
        {(schedule) => (
          <ListRow
            title={schedule().title}
            subtitle={about(schedule())}
            trailing={
              <If when={schedule().state !== State.ENDED}>
                <Switch
                  accessibilityLabel={t("schedules.goes_on", { what: schedule().title })}
                  checked={schedule().state === State.ACTIVE}
                  disabled={props.followed.trouble() !== undefined}
                  onChange={({ checked }) => void pause(schedule(), !checked)}
                />
              </If>
            }
            onPress={() => pages.push({ name: "schedule", id: schedule().id })}
          />
        )}
      </Each>
    </ListGroup>
  );
  return (
    <View class="gap-2">
      <If when={props.bare} else={<Card children={<Rows />} />}>
        <Rows />
      </If>
      <If when={failure() !== ""}>
        <View accessibilityLiveRegion="polite">
          <Text tone="destructive">{failure()}</Text>
        </View>
      </If>
    </View>
  );
}
