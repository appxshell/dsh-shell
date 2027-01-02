import type { Space } from "@appxshell/dsh-protocol/dsh";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Card, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { botName, SUPERAGENT } from "./bots";

/** The id that the default Space always has. */
export const DEFAULT_SPACE = "default";

/** What the app calls a space. */
export function spaceName(space: Space): string {
  if (space.id === DEFAULT_SPACE) return t("spaces.chat");
  return space.title === "" ? t("spaces.untitled") : space.title;
}

/** The same by its id. Empty for one that isn't there, or that nobody knows yet. */
export function nameIn({ spaces }: Followed, id: string): string {
  if (id === DEFAULT_SPACE) return t("spaces.chat");
  const space = spaces()?.find((one) => one.id === id);
  return space === undefined ? "" : spaceName(space);
}

/** Who leads a space. */
export function leadName(followed: Followed, id: string): string {
  return id === DEFAULT_SPACE
    ? SUPERAGENT
    : botName(followed, followed.spaces()?.find((one) => one.id === id)?.leadBotId ?? "");
}

type SpaceListProps = {
  spaces: Space[];
  /** Whether somebody has said something there since the person looked. */
  isNew: (id: string) => boolean;
  /** Whether something there waits for the person. */
  waits: (id: string) => boolean;
  onOpen: (space: Space) => void;
};

export function SpaceList(props: SpaceListProps) {
  const marks = (id: string) => [
    ...(props.isNew(id) ? [t("nav.new")] : []),
    ...(props.waits(id) ? [t("tasks.needs_you")] : []),
  ];
  return (
    <Card>
      <ListGroup accessibilityLabel={t("spaces.title")}>
        <Each of={props.spaces} key={(space) => space.id}>
          {(space) => (
            <ListRow
              title={spaceName(space())}
              accessibilityLabel={[spaceName(space()), ...marks(space().id)].join(", ")}
              trailing={
                <>
                  <If when={props.waits(space().id)}>
                    <View testID="waits" class="bg-warning size-2 rounded-full" />
                  </If>
                  <Icon name="chevron-right" tone="muted" />
                </>
              }
              onPress={() => props.onOpen(space())}
            >
              <Text role="label" numberOfLines={2} style={{ fontWeight: props.isNew(space().id) ? "700" : "400" }}>
                {spaceName(space())}
              </Text>
            </ListRow>
          )}
        </Each>
      </ListGroup>
    </Card>
  );
}
