// Letting one device pair with this computer: the button, and then the code until a device has used it or it has ended.

import { Clipboard, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Text } from "xshell-ui";

import type { PairingCode as Code } from "../connection/here";
import { failureInWords } from "./failures";
import { QrCode } from "./QrCode";

export function PairingCode(props: { create: () => Promise<Code> }) {
  const shown = signal<Code | null>(null);
  const outcome = signal<{ text: string; failed: boolean } | null>(null);
  const create = async () => {
    outcome.set(null);
    try {
      const code = await props.create();
      shown.set(code);
      const device = await code.paired();
      if (device !== null) outcome.set({ text: t("code.paired", { device }), failed: false });
    } catch (error) {
      outcome.set({ text: failureInWords(error), failed: true });
    }
    shown.set(null);
  };
  return (
    <View class="gap-2">
      <If
        when={shown() !== null}
        else={<Button class="self-start" label={t("code.create")} onPress={() => void create()} />}
      >
        <Card class="items-center gap-3 p-4">
          <QrCode class="size-64" text={shown()?.text ?? ""} accessibilityLabel={t("code.qr")} />
          <Text tone="muted">{t("code.keep_to_yourself")}</Text>
          <If when={shown()?.localOnly === true}>
            <Text tone="muted">{t("code.local_only")}</Text>
          </If>
          <Text testID="pairing-code" role="caption" selectable class="self-stretch text-center">
            {shown()?.text}
          </Text>
          <View class="flex-row gap-2">
            <Button label={t("code.copy")} onPress={() => void Clipboard.writeText(shown()?.text ?? "")} />
            <Button variant="ghost" label={t("computers.cancel")} onPress={() => shown()?.cancel()} />
          </View>
        </Card>
      </If>
      <View accessibilityLiveRegion="polite">
        <If when={outcome()}>{(said) => <Text tone={said().failed ? "destructive" : "muted"}>{said().text}</Text>}</If>
      </View>
    </View>
  );
}
