import type { Space } from "@appxshell/dsh-protocol/dsh";
import { t } from "nsh/i18n";
import { Card, Icon, ListGroup, ListRow } from "xshell-ui";

/** The id that the default Space always has. */
export const DEFAULT_SPACE = "default";

/** What the app calls a space. */
export function spaceName(space: Space): string {
  if (space.id === DEFAULT_SPACE) return t("spaces.chat");
  return space.title === "" ? t("spaces.untitled") : space.title;
}

export function SpaceList(props: { spaces: Space[]; onOpen: (space: Space) => void }) {
  return (
    <Card>
      <ListGroup accessibilityLabel={t("spaces.title")}>
        <Each of={props.spaces} key={(space) => space.id}>
          {(space) => (
            <ListRow
              title={spaceName(space())}
              trailing={<Icon name="chevron-right" tone="muted" />}
              onPress={() => props.onOpen(space())}
            />
          )}
        </Each>
      </ListGroup>
    </Card>
  );
}
