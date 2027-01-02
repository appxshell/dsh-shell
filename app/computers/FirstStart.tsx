// The first question on a desktop: whose dsh the person uses.

import { View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Text } from "xshell-ui";

import { useAnother, useThisComputer } from "./this-computer";

export function FirstStart() {
  return (
    <View class="gap-3">
      <Card class="gap-4 p-5">
        <Text>{t("first.here_means")}</Text>
        <Button variant="primary" label={t("here.use")} onPress={useThisComputer} />
      </Card>
      <Card class="gap-4 p-5">
        <Text>{t("first.another_means")}</Text>
        <Button label={t("first.another")} onPress={useAnother} />
      </Card>
    </View>
  );
}
