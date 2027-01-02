// Pairing this device with a computer, by the code the computer shows: scanned, or pasted where there is no camera.

import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link-nsh";
import { Button, Field, FieldError, FieldLabel, Input } from "xshell-ui";

import { CodeScanner } from "./CodeScanner";
import { failureInWords } from "./failures";

export function PairComputer(props: { onPaired: (host: JoinedHost) => void }) {
  const entered = signal("");
  const scanning = signal(false);
  // The field shows once the person wants it, or when a scanned code has failed and can be tried again.
  const pasting = signal(false);
  const pairing = signal(false);
  const failure = signal("");

  const pair = async () => {
    const code = entered().trim();
    if (code === "" || pairing()) return;
    failure.set("");
    pairing.set(true);
    try {
      const host = await Link.pair(code);
      entered.set("");
      pasting.set(false);
      props.onPaired(host);
    } catch (error) {
      // The code stays, for another try.
      failure.set(failureInWords(error));
      pasting.set(true);
    }
    pairing.set(false);
  };
  const enter = (code: string) => {
    failure.set("");
    entered.set(code);
  };
  return (
    <View class="gap-3">
      <If
        when={scanning()}
        else={
          <Button
            variant="primary"
            label={t("pair.scan")}
            busy={pairing() && !pasting()}
            disabled={pairing()}
            onPress={() => {
              enter("");
              scanning.set(true);
            }}
          />
        }
      >
        <CodeScanner
          onCancel={() => scanning.set(false)}
          onScanned={(code) => {
            scanning.set(false);
            enter(code);
            void pair();
          }}
        />
      </If>
      <If
        when={pasting()}
        else={<Button variant="ghost" label={t("pair.paste")} disabled={pairing()} onPress={() => pasting.set(true)} />}
      >
        <Field>
          <FieldLabel>{t("pair.code")}</FieldLabel>
          <View class="flex-row items-center gap-2">
            <Input
              class="flex-1"
              autoFocus
              value={entered()}
              clearable
              disabled={pairing()}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              submitBehavior="submit"
              onChange={({ value }) => enter(value)}
              onSubmit={() => void pair()}
            />
            <Button
              label={t("pair.pair")}
              busy={pairing()}
              disabled={entered().trim() === ""}
              onPress={() => void pair()}
            />
          </View>
          <FieldError>{failure() || undefined}</FieldError>
        </Field>
      </If>
    </View>
  );
}
