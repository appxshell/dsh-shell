// Everything that was handed to the person, the newest first.

import { computed, List, safeAreaInsets, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Select, Skeleton, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Nothing } from "../home/Nothing";
import { Page } from "../home/Page";
import { COLUMN, footInset } from "../home/room";
import { spaceName } from "../spaces/SpaceList";
import { DeliverableRow } from "./DeliverableList";
import { deliverablesOf } from "./deliverables";
import { type Kind, kindOf } from "./kinds";

const KINDS = {
  document: "deliverables.document",
  page: "deliverables.page",
  sheet: "deliverables.sheet",
  image: "deliverables.image",
  file: "deliverables.file",
} as const satisfies Record<Kind, string>;

const EVERY = "";

export function DeliverablesPage(props: { followed: Followed }) {
  const { followed } = props;
  const insets = safeAreaInsets();
  const kind = signal<string>(EVERY);
  const space = signal<string>(EVERY);
  const all = computed(() => deliverablesOf(followed.tasks()));
  const shown = computed(() =>
    all().filter(
      ({ spaceId, versions: [latest] }) =>
        (space() === EVERY || space() === spaceId) && (kind() === EVERY || kind() === kindOf(latest.name)),
    ),
  );
  /** Only what there is something of can be picked. */
  const kinds = () => {
    const there = new Set(all().map(({ versions: [latest] }) => kindOf(latest.name)));
    const items = (Object.keys(KINDS) as Kind[]).filter((one) => there.has(one));
    return [{ value: EVERY, label: t("deliverables.every_kind") }, ...items.map(toKind)];
  };
  const spaces = () => {
    const there = new Set(all().map(({ spaceId }) => spaceId));
    const items = (followed.spaces() ?? []).filter(({ id }) => there.has(id));
    return [
      { value: EVERY, label: t("deliverables.every_space") },
      ...items.map((one) => ({ value: one.id, label: spaceName(one) })),
    ];
  };
  return (
    <Page testID="deliverables" title={t("deliverables.title")}>
      <If when={followed.spaces() !== undefined} else={<Skeleton lines={3} class="m-4" />}>
        <If when={all().length > 0} else={<Nothing title={t("deliverables.none_yet")} text={t("deliverables.none")} />}>
          <View class={COLUMN + " flex-row gap-2 px-4 pt-4"}>
            <Select
              class="flex-1"
              accessibilityLabel={t("deliverables.by_space")}
              items={spaces()}
              value={space()}
              onChange={({ value }) => space.set(value ?? EVERY)}
            />
            <Select
              class="flex-1"
              accessibilityLabel={t("deliverables.by_kind")}
              items={kinds()}
              value={kind()}
              onChange={({ value }) => kind.set(value ?? EVERY)}
            />
          </View>
          <List
            class="flex-1"
            contentStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 + footInset(insets()) }}
            each={shown()}
            keyExtractor={({ id }) => id}
            estimatedItemSize={56}
            empty={
              <Text tone="muted" class="p-4 text-center">
                {t("deliverables.none_such")}
              </Text>
            }
          >
            {(deliverable) => (
              <View class={COLUMN}>
                <DeliverableRow followed={followed} deliverable={deliverable()} />
              </View>
            )}
          </List>
        </If>
      </If>
    </Page>
  );
}

const toKind = (kind: Kind) => ({ value: kind as string, label: t(KINDS[kind]) });
