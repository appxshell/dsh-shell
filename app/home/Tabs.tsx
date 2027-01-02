// The places of the app at the foot of a phone's screen or of a narrow window. iOS and Android have a bar for that of
// their own; a desktop has none, so there the app draws it.

import { View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { Icon as TabIcon, isAvailable, TabBar } from "nsh/mobile";
import { Icon, type IconPrimitive, Panel, Text } from "xshell-ui";

import { CHAT, DELIVERABLES, SPACES, svgOf, TASKS } from "./icons";
import { go, type Place, place } from "./places";

type TabsProps = {
  /** How many tasks wait for the person. */
  waiting: number;
  /** Whether there is something new in the default space, and in another. */
  newInChat: boolean;
  newInSpaces: boolean;
};

interface Tab {
  place: Place;
  icon: readonly IconPrimitive[];
  title: string;
  /** Empty for a dot. */
  badge?: string;
}

export function Tabs(props: TabsProps) {
  const tabs = (): Tab[] => [
    { place: "chat", icon: CHAT, title: t("spaces.chat"), ...(props.newInChat && { badge: "" }) },
    {
      place: "tasks",
      icon: TASKS,
      title: t("tasks.title"),
      ...(props.waiting > 0 && { badge: String(props.waiting) }),
    },
    { place: "spaces", icon: SPACES, title: t("spaces.title"), ...(props.newInSpaces && { badge: "" }) },
    { place: "deliverables", icon: DELIVERABLES, title: t("deliverables.title") },
  ];
  const at = () => tabs().findIndex((tab) => tab.place === place());
  return (
    <If when={isAvailable} else={<Drawn tabs={tabs()} />}>
      {/* The system makes it as tall as it likes, and never less. */}
      <TabBar
        testID="tabs"
        class="min-h-12"
        items={tabs().map(({ icon, title, badge }) => ({ title, icon: <TabIcon svg={svgOf(icon)} />, badge }))}
        selectedIndex={at()}
        onChange={({ index }) => go(tabs()[index]?.place ?? "chat")}
      />
    </If>
  );
}

function Drawn(props: { tabs: Tab[] }) {
  return (
    <Panel edge="bottom" testID="tabs" accessibilityLabel={t("nav.places")}>
      <View role="tablist" class="flex-row">
        <Each of={props.tabs} key={(tab) => tab.place}>
          {(tab) => {
            const selected = () => tab().place === place();
            const badge = () => tab().badge;
            return (
              <Button
                role="tab"
                selected={selected()}
                accessibilityLabel={
                  badge() ? `${tab().title}, ${t("desktop.waiting", { count: badge() ?? "" })}` : tab().title
                }
                class="hover:bg-foreground/5 focus-visible:outline-ring min-w-0 flex-1 items-center gap-0.5 pt-2 pb-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2"
                onPress={() => go(tab().place)}
              >
                <View class={"absolute top-0 h-0.5 w-8 rounded-full " + (selected() ? "bg-primary" : "")} />
                <View>
                  <Icon paths={tab().icon} size={20} tone={selected() ? "neutral" : "muted"} />
                  <If when={badge() !== undefined}>
                    <View
                      class={
                        "bg-warning absolute -top-1 left-3.5 items-center justify-center rounded-full " +
                        (badge() === "" ? "size-2" : "h-4 min-w-4 px-1")
                      }
                    >
                      <If when={badge()}>
                        <Text role="caption" tabular class="text-warning-foreground">
                          {badge()}
                        </Text>
                      </If>
                    </View>
                  </If>
                </View>
                <Text role="caption" tone={selected() ? "neutral" : "muted"} numberOfLines={1}>
                  {tab().title}
                </Text>
              </Button>
            );
          }}
        </Each>
      </View>
    </Panel>
  );
}
