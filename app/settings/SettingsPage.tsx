// Which computer the app shows, what it may be asked about it, and the app itself.

import { View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import { ComputerList } from "../computers/ComputerList";
import { current, joined, pick } from "../computers/current";
import { PairingCode } from "../computers/PairingCode";
import { isHost, stopUsingThisComputer, thisComputer, useThisComputer } from "../computers/this-computer";
import { CAN_HOST, type Here } from "../connection/here";
import { AppSettings } from "../desktop/AppSettings";
import { Column, Page } from "../home/Page";
import { pages } from "../home/places";
import { Section } from "../home/Section";
import { ModelKey } from "../setup/ModelKey";
import { shortStatus } from "../setup/status";

/** `host` is the one in this app, if the app shows that one. */
export function SettingsPage(props: { host?: Here; onBack: () => void }) {
  const here = () => thisComputer().state !== "unused";
  const picked = () => {
    const now = current();
    return now?.at === "joined" ? now.id : undefined;
  };
  const running = () => (props.host?.status().state === "ready" ? props.host : undefined);
  return (
    <Page title={t("settings.title")} onBack={props.onBack}>
      <Column testID="settings-page">
        <Section title={t("computers.title")} about={t("computers.means")}>
          <If when={here() || joined().length > 0}>
            <ComputerList
              here={
                here()
                  ? {
                      status: shortStatus(thisComputer()),
                      selected: current()?.at === "here",
                      onSelect: () => pick(undefined),
                      onRemove: stopUsingThisComputer,
                    }
                  : undefined
              }
              computers={joined()}
              selected={picked()}
              onSelect={({ id }) => pick(id)}
            />
          </If>
          <If when={thisComputer().state === "joined"}>
            <Text role="detail" tone="muted">
              {t("here.joined")}
            </Text>
          </If>
          <View class="flex-row flex-wrap gap-2">
            <Button label={t("computers.add")} onPress={() => pages.push({ name: "pair" })} />
            <If when={CAN_HOST && !here()}>
              <Button label={t("here.use")} onPress={() => (pick(undefined), void useThisComputer())} />
            </If>
          </View>
        </Section>
        <If when={running()}>
          {(host) => (
            <>
              <Section title={t("code.title")} about={t("code.means")}>
                <PairingCode create={host().createCode} />
              </Section>
              <Section title={t("setup.key_title")} about={t("setup.key_means")}>
                <ModelKey onSave={host().keepKey} />
              </Section>
            </>
          )}
        </If>
        <Card>
          <ListGroup>
            <ListRow
              title={t("memory.title")}
              subtitle={t("memory.means")}
              trailing={<Icon name="chevron-right" tone="muted" />}
              onPress={() => pages.push({ name: "memories" })}
            />
            <ListRow
              title={t("spending.title")}
              subtitle={t("spending.means")}
              trailing={<Icon name="chevron-right" tone="muted" />}
              onPress={() => pages.push({ name: "spending" })}
            />
          </ListGroup>
        </Card>
        <If when={CAN_HOST}>
          <AppSettings staysOpen={isHost(thisComputer())} />
        </If>
        <Text role="detail" tone="muted">
          {t("about")}
        </Text>
      </Column>
    </Page>
  );
}
