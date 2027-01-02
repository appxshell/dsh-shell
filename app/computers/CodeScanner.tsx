// The camera's picture, until it has seen a QR code.

import { cleanup, Image, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Text } from "xshell-ui";

import { asBitmap, NoCamera, scan } from "./scanning";

type CodeScannerProps = {
  /** Runs once, with the text of the code. */
  onScanned: (text: string) => void;
  onCancel: () => void;
};

export function CodeScanner(props: CodeScannerProps) {
  const failure = signal("");
  // The picture before stays until the next has loaded.
  const pictures = signal<{ now?: string; before?: string }>({});
  const show = (now?: string) => {
    const { now: before, before: old } = pictures();
    if (old) URL.revokeObjectURL(old);
    pictures.set({ now, before });
  };
  const stopping = new AbortController();
  cleanup(() => {
    stopping.abort();
    show();
    show();
  });
  const run = async () => {
    try {
      const text = await scan((picture) => show(URL.createObjectURL(asBitmap(picture))), stopping.signal);
      if (text !== null) props.onScanned(text);
    } catch (error) {
      failure.set(t(`scan.${error instanceof NoCamera ? error.reason : "failed"}`));
    }
  };
  void run();
  return (
    <View testID="scanner" class="gap-2">
      <If when={failure() === ""} else={<Text tone="destructive">{failure()}</Text>}>
        <Image
          class="aspect-square w-full rounded-lg bg-black object-cover"
          fadeDuration={0}
          src={pictures().now}
          placeholder={pictures().before}
          accessibilityLabel={t("scan.aim")}
        />
        <Text tone="muted">{t("scan.aim")}</Text>
      </If>
      <Button label={t("computers.cancel")} onPress={props.onCancel} />
    </View>
  );
}
