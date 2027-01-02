// Leads through what this computer lacks, one thing at a time. What the person has to install is a command to copy, and
// what the app can do waits for their yes. The host looks again by itself, so the next step comes without a press.

import { Clipboard, computed, platform, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Link, Spinner, Text } from "xshell-ui";

import type { Here } from "../connection/here";
import { KeyForm } from "./KeyForm";
import { type Missing, stepOf } from "./steps";

const NODE = "https://nodejs.org/en/download";

type StepProps = { host: Here; missing: Missing; onLater: () => void };

/** `onLater` runs when the person would rather not do it now, which changes nothing. */
export function Setup(props: StepProps) {
  return (
    <Card testID="setup" class="gap-4 p-5">
      <View class="gap-2">
        <Progress step={stepOf(props.missing)} />
        <Text role="caption" tone="muted">
          {t("setup.step", { step: stepOf(props.missing) })}
        </Text>
        <View accessibilityLiveRegion="polite">
          <Text role="title" headingLevel={2}>
            {t(TITLES[props.missing.state])}
          </Text>
        </View>
      </View>
      <Step {...props} />
    </Card>
  );
}

/** The same that the words under it say. */
const Progress = (props: { step: number }) => (
  <View class="flex-row gap-1.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Each of={[1, 2, 3]}>
      {(step) => (
        <View class={"h-1 flex-1 rounded-full " + (step() <= props.step ? "bg-primary" : "bg-foreground/10")} />
      )}
    </Each>
  </View>
);

const TITLES = {
  noNode: "setup.install_node",
  notInstalled: "setup.install_dsh",
  otherDsh: "setup.update_dsh",
  noPnpm: "setup.install_pnpm",
  noPlugin: "setup.add_plugin",
  otherPlugin: "setup.update_plugin",
  noModelKey: "setup.give_key",
} as const;

function Step(props: StepProps) {
  return (
    <If
      when={props.missing.state === "noModelKey"}
      else={
        <If when={stepOf(props.missing) === 2 && props.missing.state !== "noPnpm"} else={<Install {...props} />}>
          <Plugin {...props} />
        </If>
      }
    >
      <KeyForm onSave={props.host.keepKey} onCancel={props.onLater} />
    </If>
  );
}

/** What the person installs: Node.js from its own site, and the rest by a command. */
function Install(props: StepProps) {
  const command = computed(() => ("command" in props.missing ? (props.missing.command ?? undefined) : undefined));
  const why = () => {
    const missing = props.missing;
    if (missing.state === "otherDsh") {
      return t(command() === undefined ? "setup.dsh_newer" : "setup.dsh_older", { version: missing.version });
    }
    if (missing.state === "noNode") {
      return t("setup.node_why");
    }
    return t(missing.state === "noPnpm" ? "setup.pnpm_why" : "setup.dsh_why");
  };
  return (
    <>
      <Text>{why()}</Text>
      <If when={props.missing.state === "noNode"}>
        <Link label={t("setup.node_get")} href={NODE} external />
      </If>
      <If when={command()}>
        {(line) => (
          <>
            <Text>{t(platform.os === "windows" ? "setup.run_windows" : "setup.run")}</Text>
            <Card variant="soft" class="p-3">
              <Text testID="command" mono selectable>
                {line()}
              </Text>
            </Card>
          </>
        )}
      </If>
      <View class="flex-row items-center gap-2">
        <Spinner size={12} tone="muted" />
        <Text role="caption" tone="muted" class="flex-1">
          {t("setup.waiting")}
        </Text>
      </View>
      <View class="flex-row flex-wrap justify-end gap-2">
        <Button variant="ghost" label={t("setup.not_now")} onPress={props.onLater} />
        <If when={command()}>{(line) => <Copy text={line()} />}</If>
      </View>
    </>
  );
}

function Copy(props: { text: string }) {
  const copied = signal(false);
  const copy = async () => {
    await Clipboard.writeText(props.text);
    copied.set(true);
  };
  return <Button variant="primary" label={t(copied() ? "setup.copied" : "setup.copy")} onPress={copy} />;
}

/** Adding our plugin, or putting the one that came with this app in the place of another. */
function Plugin(props: StepProps) {
  const failure = signal("");
  /** It is added, but the person runs dsh themselves, and theirs still has the other one loaded. */
  const startAgain = signal(false);
  const other = () => props.missing.state === "otherPlugin";
  const add = async () => {
    failure.set("");
    try {
      await props.host.addPlugin();
      startAgain.set(other());
    } catch (error) {
      failure.set(t("setup.plugin_failed", { why: error instanceof Error ? error.message : String(error) }));
    }
  };
  return (
    <>
      <Text>{t(startAgain() ? "setup.start_dsh_again" : other() ? "setup.other_plugin_why" : "setup.plugin_why")}</Text>
      <If when={!startAgain()}>
        <Text tone="muted">{t("setup.plugin_means")}</Text>
      </If>
      <If when={failure() !== ""}>
        <View accessibilityLiveRegion="polite">
          <Text tone="destructive" selectable>
            {failure()}
          </Text>
        </View>
      </If>
      <View class="flex-row flex-wrap justify-end gap-2">
        <Button variant="ghost" label={t("setup.not_now")} onPress={props.onLater} />
        <If when={!startAgain()}>
          <Button variant="primary" label={t(other() ? "setup.update" : "setup.add")} onPress={add} />
        </If>
      </View>
    </>
  );
}
