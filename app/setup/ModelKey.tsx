// Another model key in the place of the one that dsh has, such as when DeepSeek no longer takes it.

import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Text } from "xshell-ui";

import { KeyForm } from "./KeyForm";

export function ModelKey(props: { onSave: (key: string) => Promise<void> }) {
  const open = signal(false);
  const saved = signal(false);
  const close = () => open.set(false);
  return (
    <View class="gap-2">
      <If
        when={open()}
        else={
          <Button
            class="self-start"
            label={t("setup.change_key")}
            onPress={() => {
              saved.set(false);
              open.set(true);
            }}
          />
        }
      >
        <Card class="gap-3 p-(--space-container)">
          <KeyForm onSave={props.onSave} onSaved={() => (saved.set(true), close())} onCancel={close} />
        </Card>
      </If>
      <If when={saved()}>
        <View accessibilityLiveRegion="polite">
          <Text tone="muted">{t("setup.key_changed")}</Text>
        </View>
      </If>
    </View>
  );
}
