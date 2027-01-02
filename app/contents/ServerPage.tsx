// Adding an MCP server to a space. It is someone else's program or service, so the page says what that means before the
// person adds it. What it signs in with goes to the host with the request, and never comes back.

import { Scroll, type Signal, signal, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import {
  Button,
  Card,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  ListRow,
  PasswordInput,
  SegmentedControl,
  Switch,
  Text,
} from "xshell-ui";

import type { Followed } from "../connection/follow";
import { PageHeader } from "../home/PageHeader";
import { addServer, whyNot } from "./contents";

type Kind = "program" | "address";

interface Secret {
  name: Signal<string>;
  value: Signal<string>;
}

export function ServerPage(props: { followed: Followed; id: string; onBack: () => void }) {
  const { host, trouble } = props.followed;
  const kind = signal<Kind>(host.here ? "program" : "address");
  const title = signal("");
  const at = signal<Record<Kind, string>>({ program: "", address: "" });
  const secrets = signal<Secret[]>([]);
  const onlyReads = signal(false);
  const trying = signal(false);
  const failure = signal("");

  const another = () => secrets.set([...secrets(), { name: signal(""), value: signal("") }]);
  const filled = () =>
    secrets()
      .map((secret) => [secret.name().trim(), secret.value()] as const)
      .filter(([name, value]) => name !== "" || value !== "");
  const complete = () =>
    title().trim() !== "" &&
    at()[kind()].trim() !== "" &&
    filled().every(([name, value]) => name !== "" && value !== "");

  const add = async () => {
    if (!complete() || trying()) return;
    failure.set("");
    trying.set(true);
    try {
      await addServer(host, {
        spaceId: props.id,
        title: title().trim(),
        at: { case: kind() === "program" ? "commandLine" : "url", value: at()[kind()].trim() },
        secrets: Object.fromEntries(filled()),
        onlyReads: onlyReads(),
      });
      props.onBack();
    } catch (error) {
      // All that was typed stays, for another try.
      failure.set(whyNot(error));
    }
    trying.set(false);
  };
  return (
    <NavPage
      title={t("contents.add_server")}
      header={<PageHeader title={t("contents.add_server")} onBack={props.onBack} />}
    >
      <Scroll
        testID="server"
        class="bg-background flex-1"
        contentClass="gap-5 p-4"
        keyboardShouldPersistTaps="handled"
        style={{ paddingBottom: "env(keyboard-inset-height)" }}
      >
        <Field disabled={trying()}>
          <FieldLabel>{t("contents.name")}</FieldLabel>
          <Input testID="name" value={title()} onChange={({ value }) => title.set(value)} />
        </Field>
        <If when={host.here} else={<Text tone="muted">{t("contents.only_address")}</Text>}>
          <SegmentedControl<Kind>
            accessibilityLabel={t("contents.where")}
            value={kind()}
            disabled={trying()}
            items={[
              { value: "program", label: t("contents.program") },
              { value: "address", label: t("contents.address") },
            ]}
            onChange={({ value }) => kind.set(value)}
          />
        </If>
        <Field disabled={trying()}>
          <FieldLabel>{t(kind() === "program" ? "contents.command" : "contents.url")}</FieldLabel>
          <Input
            testID="at"
            placeholder={kind() === "program" ? "npx -y some-mcp-server" : "https://"}
            value={at()[kind()]}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={kind() === "address" ? "url" : undefined}
            onChange={({ value }) => at.set({ ...at(), [kind()]: value })}
          />
          <FieldDescription>{t("contents.from_its_maker")}</FieldDescription>
        </Field>
        <View class="gap-3">
          <Each of={secrets()} key={(secret) => secret}>
            {(secret) => <SecretFields secret={secret()} kind={kind()} disabled={trying()} />}
          </Each>
          <Text role="caption" tone="muted">
            {t("contents.secrets_mean")}
          </Text>
          <View class="flex-row">
            <Button label={t("contents.add_secret")} disabled={trying()} onPress={another} />
          </View>
        </View>
        <Card>
          <ListRow
            title={t("contents.only_reads")}
            subtitle={t("contents.only_reads_means")}
            trailing={
              <Switch
                testID="only-reads"
                accessibilityLabel={t("contents.only_reads")}
                checked={onlyReads()}
                disabled={trying()}
                onChange={({ checked }) => onlyReads.set(checked)}
              />
            }
          />
        </Card>
        <Card testID="warning" class="gap-2 p-(--space-container)">
          <Text role="headline">
            {t(kind() === "program" ? "contents.program_warning" : "contents.address_warning")}
          </Text>
          <Text>{t(kind() === "program" ? "contents.program_means" : "contents.address_means")}</Text>
          <Text>{t(onlyReads() ? "contents.unasked" : "contents.asked")}</Text>
        </Card>
        <View class="gap-2" accessibilityLiveRegion="polite">
          <If when={trying()}>
            <Text tone="muted">{t("contents.trying")}</Text>
          </If>
          <If when={failure() !== ""}>
            <Text testID="failure" tone="destructive" selectable>
              {failure()}
            </Text>
          </If>
        </View>
        <Button
          variant="primary"
          label={t(kind() === "program" ? "contents.run_and_add" : "contents.add")}
          busy={trying()}
          disabled={!complete() || trouble() !== undefined}
          onPress={() => void add()}
        />
      </Scroll>
    </NavPage>
  );
}

function SecretFields(props: { secret: Secret; kind: Kind; disabled: boolean }) {
  return (
    <View class="gap-3">
      <Field disabled={props.disabled}>
        <FieldLabel>{t(props.kind === "program" ? "contents.variable" : "contents.header")}</FieldLabel>
        <Input
          testID="secret-name"
          placeholder={props.kind === "program" ? "API_KEY" : "Authorization"}
          value={props.secret.name()}
          autoCapitalize="none"
          autoCorrect={false}
          onChange={({ value }) => props.secret.name.set(value)}
        />
      </Field>
      <Field disabled={props.disabled}>
        <FieldLabel>{t("contents.secret")}</FieldLabel>
        <PasswordInput
          testID="secret-value"
          autoComplete="off"
          value={props.secret.value()}
          onChange={({ value }) => props.secret.value.set(value)}
        />
      </Field>
    </View>
  );
}
