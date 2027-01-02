import { t } from "nsh/i18n";
import { Icon, ListRow } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { DELIVERABLES } from "../home/icons";
import { pages } from "../home/places";
import { nameIn } from "../spaces/SpaceList";
import type { Deliverable, Version } from "./deliverables";
import { inLocalTime } from "./time";

/** One of them, by its latest version: what it is called, where it is from and since when. */
export function DeliverableRow(props: { followed: Followed; deliverable: Deliverable }) {
  const version = () => props.deliverable.versions[0];
  const about = () =>
    [nameIn(props.followed, props.deliverable.spaceId), ...nth(version()), inLocalTime(version().deliveredAt)]
      .filter((part) => part !== "")
      .join(" · ");
  return (
    <FileRow
      title={version().name}
      subtitle={about()}
      onPress={() => pages.push({ name: "deliverable", url: version().url })}
    />
  );
}

/** The first one needs no number. */
const nth = ({ number }: Version) => (number > 1 ? [t("deliverables.version", { number: String(number) })] : []);

/** A file that opens when it is pressed. */
export function FileRow(props: { title: string; subtitle?: string; onPress: () => void }) {
  return (
    <ListRow
      leading={<Icon paths={DELIVERABLES} tone="accent" />}
      title={props.title}
      subtitle={props.subtitle}
      trailing={<Icon name="chevron-right" tone="muted" />}
      onPress={props.onPress}
    />
  );
}
