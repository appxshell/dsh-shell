// The places of the app beside what the person has open, in a window that is wide enough.

import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import {
  Badge,
  Collapsible,
  Icon,
  IconButton,
  type IconPrimitive,
  ListGroup,
  ListRow,
  Panel,
  Separator,
  Text,
} from "xshell-ui";

import type { Followed } from "../connection/follow";
import { DEFAULT_SPACE, spaceName, spacesInUse, spacesPutAway } from "../spaces/SpaceList";
import { waitingIn } from "../tasks/TaskList";
import type { Computer } from "./computer";
import { CHAT, DELIVERABLES, TASKS } from "./icons";
import { Mark } from "./Mark";
import { go, inSettings, openedSpace, openNewSpace, openSettings, openSpace, place } from "./places";

const WIDTH = 240;

type SidebarProps = { computer: Computer; followed: Followed; isNew: (spaceId: string) => boolean };

export function Sidebar(props: SidebarProps) {
  const others = () => spacesInUse(props.followed) ?? [];
  const putAway = () => spacesPutAway(props.followed);
  const waiting = () => waitingIn(props.followed.tasks());
  const isAt = (where: "tasks" | "deliverables") => place() === where && !inSettings();
  return (
    <Panel
      edge="left"
      testID="sidebar"
      accessibilityLabel={t("nav.places")}
      class="h-full shrink-0"
      style={{ width: WIDTH }}
    >
      <View class="flex-1 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <View class="h-12 flex-row items-center gap-2 px-4">
          <Mark size={18} />
          <Text role="title" numberOfLines={1}>
            DSH Shell
          </Text>
        </View>
        <ListGroup accessibilityLabel={t("nav.places")}>
          <PlaceRow
            icon={CHAT}
            name={t("spaces.chat")}
            selected={openedSpace() === DEFAULT_SPACE}
            isNew={props.isNew(DEFAULT_SPACE)}
            waits={waitingIn(props.followed.tasks(), DEFAULT_SPACE) > 0}
            onPress={() => openSpace(DEFAULT_SPACE)}
          />
          <PlaceRow
            icon={TASKS}
            name={t("tasks.title")}
            selected={isAt("tasks")}
            count={waiting()}
            onPress={() => go("tasks")}
          />
          <PlaceRow
            icon={DELIVERABLES}
            name={t("deliverables.title")}
            selected={isAt("deliverables")}
            onPress={() => go("deliverables")}
          />
        </ListGroup>
        <Scroll class="min-h-0 flex-1">
          <View class="flex-row items-center justify-between pt-3 pr-3 pb-1 pl-4">
            <Text role="caption" tone="muted" headingLevel={2}>
              {t("spaces.title")}
            </Text>
            <IconButton
              variant="ghost"
              accessibilityLabel={t("new.title")}
              icon={<Icon name="plus" tone="muted" />}
              disabled={props.followed.trouble() !== undefined}
              onPress={openNewSpace}
            />
          </View>
          <If when={others().length > 0}>
            <ListGroup accessibilityLabel={t("spaces.title")}>
              <Each of={others()} key={({ id }) => id}>
                {(space) => (
                  <PlaceRow
                    name={spaceName(space())}
                    selected={openedSpace() === space().id}
                    isNew={props.isNew(space().id)}
                    waits={waitingIn(props.followed.tasks(), space().id) > 0}
                    onPress={() => openSpace(space().id)}
                  />
                )}
              </Each>
            </ListGroup>
          </If>
          <If when={putAway().length > 0}>
            <View class="px-1 pt-3">
              <Collapsible testID="put-away" title={t("spaces.put_away", { count: String(putAway().length) })}>
                <ListGroup accessibilityLabel={t("spaces.put_away", { count: String(putAway().length) })}>
                  <Each of={putAway()} key={({ id }) => id}>
                    {(space) => (
                      <PlaceRow
                        name={spaceName(space())}
                        selected={openedSpace() === space().id}
                        onPress={() => openSpace(space().id)}
                      />
                    )}
                  </Each>
                </ListGroup>
              </Collapsible>
            </View>
          </If>
        </Scroll>
        <Separator />
        <ListGroup>
          <ListRow
            testID="settings"
            leading={<Icon name="settings" />}
            title={t("settings.title")}
            selected={inSettings()}
            onPress={openSettings}
          >
            <Text role="label">{t("settings.title")}</Text>
            <View class="flex-row items-center gap-1.5">
              <View class={"size-1.5 rounded-full " + (props.computer.state().well ? "bg-success" : "bg-warning")} />
              <Text testID="computer" role="detail" tone="muted" numberOfLines={1} class="min-w-0 flex-1">
                {t("nav.computer", { name: props.computer.name(), state: props.computer.state().text })}
              </Text>
            </View>
          </ListRow>
        </ListGroup>
      </View>
    </Panel>
  );
}

type PlaceRowProps = {
  /** The places that are always there have one. */
  icon?: readonly IconPrimitive[];
  name: string;
  selected: boolean;
  /** Somebody has said something there since the person looked. */
  isNew?: boolean;
  /** Something there waits for the person. */
  waits?: boolean;
  /** How much of it waits for the person. */
  count?: number;
  onPress: () => void;
};

function PlaceRow(props: PlaceRowProps) {
  const inWords = () =>
    [
      props.name,
      ...(props.isNew ? [t("nav.new")] : []),
      ...(props.waits ? [t("tasks.needs_you")] : []),
      ...(props.count ? [t("desktop.waiting", { count: String(props.count) })] : []),
    ].join(", ");
  return (
    <ListRow
      title={props.name}
      accessibilityLabel={inWords()}
      leading={props.icon && <Icon paths={props.icon} tone={props.selected ? "accent" : undefined} />}
      trailing={
        <>
          <If when={props.count}>{(count) => <Badge label={String(count())} tone="warning" />}</If>
          <If when={props.waits}>
            <View testID="waits" class="bg-warning size-2 rounded-full" />
          </If>
        </>
      }
      selected={props.selected}
      onPress={props.onPress}
    >
      <Text role="label" numberOfLines={1} style={{ fontWeight: props.isNew ? "700" : "400" }}>
        {props.name}
      </Text>
    </ListRow>
  );
}
