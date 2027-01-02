import type { Space } from "@appxshell/dsh-protocol/dsh";
import { t } from "nsh/i18n";
import { Card, ListGroup, ListRow } from "xshell-ui";

/** The id that the default Space always has. */
const DEFAULT_SPACE = "default";

/** What the app calls a space. */
export function spaceName(space: Space): string {
  if (space.id === DEFAULT_SPACE) return t("spaces.chat");
  return space.title === "" ? t("spaces.untitled") : space.title;
}

export function SpaceList(props: { spaces: Space[] }) {
  return (
    <Card>
      <ListGroup accessibilityLabel={t("spaces.title")}>
        <Each of={props.spaces} key={(space) => space.id}>
          {(space) => <ListRow title={spaceName(space())} />}
        </Each>
      </ListGroup>
    </Card>
  );
}
