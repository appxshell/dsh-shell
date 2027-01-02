// Everything that was handed to the person, the newest first.

import { computed, List, safeAreaInsets, signal, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { Select, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { PageHeader } from "../home/PageHeader";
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

export function DeliverablesPage(props: { followed: Followed; onBack: () => void }) {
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
    <NavPage
      title={t("deliverables.title")}
      header={<PageHeader title={t("deliverables.title")} onBack={props.onBack} />}
    >
      <View testID="deliverables" class="bg-background flex-1">
        <View class="w-full max-w-xl flex-row gap-2 self-center px-4 pt-4">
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
          class="w-full max-w-xl flex-1 self-center"
          contentStyle={{ paddingHorizontal: 4, paddingTop: 12, paddingBottom: 16 + insets().bottom }}
          each={shown()}
          keyExtractor={({ id }) => id}
          estimatedItemSize={56}
          empty={
            <Text tone="muted" class="p-4 text-center">
              {t("deliverables.none_such")}
            </Text>
          }
        >
          {(deliverable) => <DeliverableRow followed={followed} deliverable={deliverable()} />}
        </List>
      </View>
    </NavPage>
  );
}

const toKind = (kind: Kind) => ({ value: kind as string, label: t(KINDS[kind]) });
