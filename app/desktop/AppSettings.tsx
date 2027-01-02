// What the person decides about the app as a program of their desktop: whether it opens when they log in, and that it ends.

import { effect, platform, signal, View } from "nsh";
import { Application, Menu, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import { Button, Card, ListGroup, ListRow, Switch, Text } from "xshell-ui";

import { Section } from "../home/Section";

/** `staysOpen` when closing the window doesn't end the app, since others use its host. */
export function AppSettings(props: { staysOpen: boolean }) {
  return (
    <Section testID="app-settings" title={t("desktop.title")}>
      <AtLogin />
      <If when={props.staysOpen}>
        <Text tone="muted">{t(platform.os === "macos" ? "desktop.stays_in_menu_bar" : "desktop.stays_in_tray")}</Text>
        <View class="flex-row">
          <Button label={t("desktop.quit")} onPress={() => Menu.perform("quit")} />
        </View>
      </If>
    </Section>
  );
}

function AtLogin() {
  const on = signal(false);
  const failure = signal("");
  const read = async () => on.set(await Application.launchAtLogin());
  effect(() => {
    // The person may have changed it in the system's settings meanwhile.
    if (Window.get("main")?.state()?.focused !== false) void read();
  });

  const change = async (wanted: boolean) => {
    failure.set("");
    try {
      await Application.setLaunchAtLogin(wanted);
    } catch (error) {
      failure.set(inWords(error));
    }
    await read();
    // macOS can leave the last word to the person.
    if (wanted && !on() && failure() === "") failure.set(t("desktop.login_to_allow"));
  };
  return (
    <View class="gap-2">
      <Card>
        <ListGroup>
          <ListRow
            title={t("desktop.at_login")}
            subtitle={t("desktop.at_login_means")}
            trailing={
              <Switch
                testID="at-login"
                accessibilityLabel={t("desktop.at_login")}
                checked={on()}
                onChange={({ checked }) => void change(checked)}
              />
            }
          />
        </ListGroup>
      </Card>
      <If when={failure() !== ""}>
        <View accessibilityLiveRegion="polite">
          <Text tone="destructive">{failure()}</Text>
        </View>
      </If>
    </View>
  );
}

function inWords(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const unavailable = "code" in error && error.code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";
  return unavailable ? t("desktop.login_unavailable") : t("desktop.login_failed", { why: error.message });
}
