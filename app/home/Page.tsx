// A page of the app: its title, the way back or to the settings, and below them what stands between the person and the
// computer that the app shows, which is the same on every page. iOS and Android draw the header themselves.

import { context, type JSX, safeAreaInsets, Scroll, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { Icon, IconButton, Panel, Text } from "xshell-ui";

import { HostLine } from "./HostLine";
import { openSettings } from "./places";
import { COLUMN, footInset, hasSidebar } from "./room";

type PageProps = {
  title: string;
  /** Left out on the first page of a place. */
  onBack?: () => void;
  trailing?: JSX.Element;
  children: JSX.Element;
  testID?: string;
};

/** Set around a page that lies in the panel beside another one. */
export const InPanel = context(false);

export function Page(props: PageProps) {
  // Where it is, it stays.
  return InPanel() ? <Aside {...props} /> : <Whole {...props} />;
}

/** What is wrong with the computer is said on the page beside it. */
function Aside(props: PageProps) {
  return (
    <View testID={props.testID} class="min-h-0 flex-1">
      <View class="h-12 flex-row items-center gap-2 pr-2 pl-4">
        <Text role="label" headingLevel={2} class="min-w-0 flex-1" numberOfLines={1}>
          {props.title}
        </Text>
        <If when={props.onBack}>
          {(close) => (
            <IconButton
              variant="ghost"
              accessibilityLabel={t("close")}
              icon={<Icon name="x" />}
              onPress={() => close()()}
            />
          )}
        </If>
      </View>
      {props.children}
    </View>
  );
}

function Whole(props: PageProps) {
  /** A sidebar has them in sight. */
  const settings = () => props.onBack === undefined && !hasSidebar();
  const Settings = () => (
    <IconButton
      variant="ghost"
      accessibilityLabel={t("settings.title")}
      icon={<Icon name="settings" />}
      onPress={openSettings}
    />
  );
  return (
    <NavPage
      title={props.title}
      popOnBack={props.onBack !== undefined}
      headerBackVisible={props.onBack !== undefined}
      headerLeft={settings() ? <Settings /> : undefined}
      headerRight={props.trailing}
      header={
        <Panel edge="top">
          <View class="h-12 flex-row items-center gap-2 px-3">
            <If when={props.onBack}>
              {(back) => (
                <IconButton
                  variant="ghost"
                  accessibilityLabel={t("back")}
                  icon={<Icon name="chevron-left" />}
                  onPress={() => back()()}
                />
              )}
            </If>
            <If when={settings()}>
              <Settings />
            </If>
            <Text role="title" headingLevel={1} class="min-w-0 flex-1 px-1" numberOfLines={1}>
              {props.title}
            </Text>
            {props.trailing}
          </View>
        </Panel>
      }
    >
      <View testID={props.testID} class="bg-background flex-1">
        <HostLine />
        {props.children}
      </View>
    </NavPage>
  );
}

/** All that a page holds, from top to bottom, when it is more than one list. */
export function Column(props: { children: JSX.Element; testID?: string }) {
  const insets = safeAreaInsets();
  return (
    <Scroll
      testID={props.testID}
      class="flex-1"
      keyboardShouldPersistTaps="handled"
      style={{ paddingBottom: "env(keyboard-inset-height)" }}
    >
      <View class={COLUMN + " gap-6 p-4"} style={{ paddingBottom: 24 + footInset(insets()) }}>
        {props.children}
      </View>
    </Scroll>
  );
}
