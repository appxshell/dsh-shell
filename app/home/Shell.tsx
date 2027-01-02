// The app once there is a computer to show: its places, what is open in them, and, in a wide window, the sidebar and the
// panel of the space that is open. They are the same pages however wide the window is, so that nothing in them is lost
// when it changes.

import { cleanup, computed, keymap, lifecycle, platform, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Panel } from "xshell-ui";

import { ActivityPage } from "../activity/ActivityPage";
import { follow } from "../connection/follow";
import { inWords, isNotPaired } from "../connection/trouble";
import { unreadIn } from "../connection/unread";
import { forgetDrafts } from "../spaces/drafts";
import { DEFAULT_SPACE } from "../spaces/SpaceList";
import { hasSomething, SpaceOverview } from "../spaces/SpaceOverview";
import { waitingIn } from "../tasks/TaskList";
import { TaskPage } from "../tasks/TaskPage";
import { type Beside, besideSpace, closeBeside } from "./beside";
import type { Computer } from "./computer";
import { type Line, LineContext } from "./HostLine";
import { InPanel } from "./Page";
import { Pages } from "./Pages";
import { go, openedSpace, openSettings, openSpace, pages, startOver, topPage } from "./places";
import { hasPanel, hasSidebar, hasTabs } from "./room";
import { Sidebar } from "./Sidebar";
import { Tabs } from "./Tabs";

const PANEL_WIDTH = 300;
/** With a task or what was done in it, which are read. */
const WIDE_PANEL_WIDTH = 380;

/** For one computer. Another one has a shell of its own. */
export function Shell(props: { computer: Computer }) {
  const { computer } = props;
  const followed = follow(computer.connection);
  cleanup(followed.stop);
  cleanup(() => {
    startOver();
    closeBeside();
    forgetDrafts();
  });

  const line = computed<Line | undefined>(() => {
    const own = computer.trouble?.();
    if (own !== undefined) return own;
    const trouble = followed.trouble();
    if (trouble === undefined) {
      return followed.spaces() === undefined
        ? { text: t("host.connecting", { name: computer.name() }), wrong: false }
        : undefined;
    }
    const again = { label: t("pair.again"), onPress: () => (openSettings(), pages.push({ name: "pair" })) };
    return { text: inWords(trouble), wrong: true, ...(isNotPaired(trouble) && { act: again }) };
  });

  const looking = () => (lifecycle() !== "background" && topPage()?.name === "space" ? openedSpace() : undefined);
  const isNew = unreadIn(followed, computer.id, looking);
  const waiting = () => waitingIn(followed.tasks());

  const panelWanted = signal(true);
  const beside = computed(() => {
    const page = topPage();
    return page?.name === "space" && hasPanel() && hasSomething(followed, page.id) ? page.id : undefined;
  });
  const opened = computed(() => {
    const page = topPage();
    return page?.name === "space" && hasPanel() ? besideSpace(page.id) : undefined;
  });
  const about = (id: string) => {
    if (besideSpace(id) !== undefined && hasPanel()) closeBeside();
    else if (hasPanel()) panelWanted.set(!panelWanted());
    else pages.push({ name: "about", id });
  };

  if (platform.desktop) {
    cleanup(
      keymap.bind({
        "mod+1": () => openSpace(DEFAULT_SPACE),
        "mod+2": () => go("tasks"),
        "mod+3": () => go("deliverables"),
        "mod+,": openSettings,
      }),
    );
  }

  return (
    <LineContext.Provider value={line}>
      <View testID="shell" class="bg-background flex-1 flex-row">
        <If when={hasSidebar()}>
          <Sidebar computer={computer} followed={followed} isNew={isNew} />
        </If>
        <View class="min-w-0 flex-1">
          <Pages computer={computer} followed={followed} isNew={isNew} onAbout={about} />
          <If when={hasTabs()}>
            <Tabs
              waiting={waiting()}
              newInChat={isNew(DEFAULT_SPACE)}
              newInSpaces={(followed.spaces() ?? []).some(({ id }) => id !== DEFAULT_SPACE && isNew(id))}
            />
          </If>
        </View>
        <If
          when={opened()}
          else={
            <If when={panelWanted() ? beside() : undefined}>
              {(id) => (
                <Panel
                  edge="right"
                  testID="panel"
                  accessibilityLabel={t("about_space.title")}
                  class="h-full shrink-0"
                  style={{ width: PANEL_WIDTH }}
                >
                  <SpaceOverview followed={followed} id={id()} />
                </Panel>
              )}
            </If>
          }
        >
          <Panel edge="right" testID="beside" class="h-full shrink-0" style={{ width: WIDE_PANEL_WIDTH }}>
            <InPanel.Provider value={true}>
              <Each of={opened() === undefined ? [] : [opened() as Beside]} key={({ name, id }) => `${name}/${id}`}>
                {(one) =>
                  one().name === "task" ? (
                    <TaskPage followed={followed} id={one().id} onBack={closeBeside} />
                  ) : (
                    <ActivityPage followed={followed} id={one().id} onBack={closeBeside} />
                  )
                }
              </Each>
            </InPanel.Provider>
          </Panel>
        </If>
      </View>
    </LineContext.Provider>
  );
}
