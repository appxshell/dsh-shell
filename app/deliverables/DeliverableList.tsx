import type { JSX } from "nsh";
import { t } from "nsh/i18n";
import { Card, Icon, ListGroup, ListRow } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { pages } from "../home/stack";
import { spaceName } from "../spaces/SpaceList";
import type { Deliverable, Version } from "./deliverables";
import { inLocalTime } from "./time";

/** Where it was handed over, in the app's words for it. */
export function placeOf({ spaces }: Followed, { spaceId }: Deliverable): string {
  const space = spaces()?.find(({ id }) => id === spaceId);
  return space === undefined ? "" : spaceName(space);
}

/** One of them, by its latest version: what it is called, where it is from and since when. */
export function DeliverableRow(props: { followed: Followed; deliverable: Deliverable }) {
  const version = () => props.deliverable.versions[0];
  const about = () =>
    [placeOf(props.followed, props.deliverable), ...nth(version()), inLocalTime(version().deliveredAt)]
      .filter((part) => part !== "")
      .join(" · ");
  return (
    <FileRow
      title={version().name}
      subtitle={about()}
      onPress={() => pages.push({ name: "deliverable", followed: props.followed, url: version().url })}
    />
  );
}

/** The first one needs no number. */
const nth = ({ number }: Version) => (number > 1 ? [t("deliverables.version", { number: String(number) })] : []);

/** A file that opens when it is pressed. */
export function FileRow(props: { title: string; subtitle?: string; onPress: () => void }) {
  return (
    <ListRow
      title={props.title}
      subtitle={props.subtitle}
      trailing={<Icon name="chevron-right" tone="muted" />}
      onPress={props.onPress}
    />
  );
}

export function DeliverableList(props: { followed: Followed; deliverables: Deliverable[]; children?: JSX.Element }) {
  return (
    <Card>
      <ListGroup accessibilityLabel={t("deliverables.title")}>
        <Each of={props.deliverables} key={({ id }) => id}>
          {(deliverable) => <DeliverableRow followed={props.followed} deliverable={deliverable()} />}
        </Each>
        {props.children}
      </ListGroup>
    </Card>
  );
}
