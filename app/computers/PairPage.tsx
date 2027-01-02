// Pairing with one more computer.

import { t } from "nsh/i18n";
import { Text } from "xshell-ui";

import { Column, Page } from "../home/Page";
import { startOver } from "../home/places";
import { pick } from "./current";
import { PairComputer } from "./PairComputer";

export function PairPage(props: { onBack: () => void }) {
  return (
    <Page title={t("computers.add")} onBack={props.onBack}>
      <Column testID="pair">
        <Text tone="muted">{t("pair.how")}</Text>
        {/* The app then shows that computer, from its first page. */}
        <PairComputer onPaired={({ id }) => (pick(id), startOver())} />
      </Column>
    </Page>
  );
}
