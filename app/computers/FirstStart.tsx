// The first question on a desktop: whose dsh the person uses.

import { View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Text } from "xshell-ui";

import { useAnother, useThisComputer } from "./this-computer";

export function FirstStart() {
  return (
    <View testID="first-start" class="gap-6">
      <View class="gap-2">
        <Text tone="muted">{t("first.here_means")}</Text>
        <Button variant="primary" label={t("here.use")} onPress={useThisComputer} />
      </View>
      <View class="gap-2">
        <Text tone="muted">{t("first.another_means")}</Text>
        <Button label={t("first.another")} onPress={useAnother} />
      </View>
    </View>
  );
}
