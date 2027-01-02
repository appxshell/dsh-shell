// The model key: typed or pasted here, tried, and given to dsh. The app keeps it no longer than this form is there.

import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Field, FieldDescription, FieldError, FieldLabel, Link, PasswordInput, Text } from "xshell-ui";

const KEYS = "https://platform.deepseek.com/api_keys";

type KeyFormProps = { onSave: (key: string) => Promise<void>; onSaved?: () => void; onCancel: () => void };

export function KeyForm(props: KeyFormProps) {
  const key = signal("");
  const failure = signal("");
  const save = async () => {
    if (key().trim() === "") return;
    failure.set("");
    try {
      await props.onSave(key());
      key.set("");
      props.onSaved?.();
    } catch (error) {
      failure.set(inWords(error));
    }
  };
  return (
    <>
      <Text>{t("setup.key_why")}</Text>
      <Link label={t("setup.key_get")} href={KEYS} external />
      <Field>
        <FieldLabel>{t("setup.key")}</FieldLabel>
        <PasswordInput
          testID="model-key"
          autoComplete="off"
          value={key()}
          onChange={({ value }) => key.set(value)}
          onSubmit={() => void save()}
        />
        <FieldDescription>{t("setup.key_stays")}</FieldDescription>
        <FieldError>{failure()}</FieldError>
      </Field>
      <Text tone="muted">{t("setup.search_costs")}</Text>
      <View class="flex-row flex-wrap justify-end gap-2">
        <Button variant="ghost" label={t("setup.not_now")} onPress={props.onCancel} />
        <Button variant="primary" label={t("setup.key_save")} disabled={key().trim() === ""} onPress={save} />
      </View>
    </>
  );
}

function inWords(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (code === "ERR_SETUP_KEY_REFUSED") return t("setup.key_refused");
  if (code === "ERR_SETUP_KEY_NOT_TRIED") return t("setup.key_not_tried");
  return t("setup.key_not_kept");
}
