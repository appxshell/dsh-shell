// This computer, when the person uses its dsh: what is missing for it to work, what it has, and a code for a device.

import { computed, View } from "nsh";
import { t } from "nsh/i18n";
import { Text } from "xshell-ui";

import { PairingCode } from "../computers/PairingCode";
import type { ThisComputer } from "../computers/this-computer";
import type { Here as Host, HostStatus } from "../connection/here";
import { linked } from "../connection/link";
import { ModelKey } from "../setup/ModelKey";
import { Setup } from "../setup/Setup";
import { missing } from "../setup/steps";
import { Overview } from "./Overview";

export function Here(props: { computer: ThisComputer }) {
  const host = computed(() => (props.computer.state === "host" ? props.computer.host : undefined));
  const joined = computed(() => (props.computer.state === "joined" ? props.computer.id : undefined));
  const failure = computed(() => (props.computer.state === "failed" ? props.computer.why : undefined));
  return (
    <View class="gap-6">
      <Text role="title" headingLevel={2}>
        {t("here.title")}
      </Text>
      <If when={props.computer.state === "starting"}>
        <Text tone="muted">{statusInWords({ state: "starting" })}</Text>
      </If>
      <If when={failure()}>{(why) => <Text tone="destructive">{t("here.failed", { why: why() })}</Text>}</If>
      <If when={joined()}>
        {(id) => (
          <>
            <Text tone="muted">{t("here.joined")}</Text>
            <Overview host={linked(id())} />
          </>
        )}
      </If>
      <If when={host()}>{(running) => <Running host={running()} />}</If>
    </View>
  );
}

/** The host in this app. */
export function Running(props: { host: Host }) {
  const ready = () => props.host.status().state === "ready";
  const lacking = computed(() => missing(props.host.status()));
  // What was read stays when dsh goes away later.
  const wasReady = computed<boolean>((before) => before === true || ready());
  return (
    <View class="gap-6">
      <If when={!ready()}>
        <View accessibilityLiveRegion="polite">
          <Text testID="status" tone={props.host.status().state === "starting" ? "muted" : "destructive"}>
            {statusInWords(props.host.status())}
          </Text>
        </View>
        <If when={lacking()}>{(what) => <Setup host={props.host} missing={what()} />}</If>
      </If>
      <If when={wasReady()}>
        <Overview host={props.host.connection} quiet={!ready()} />
      </If>
      <If when={lacking() === undefined}>
        <PairingCode create={props.host.createCode} />
      </If>
      <If when={ready()}>
        <ModelKey onSave={props.host.keepKey} />
      </If>
    </View>
  );
}

const STATUS = {
  starting: "here.starting",
  ready: "here.ready",
  noNode: "here.not_installed",
  notInstalled: "here.not_installed",
  otherDsh: "here.other_dsh",
  noPnpm: "here.no_plugin",
  noPlugin: "here.no_plugin",
  otherPlugin: "here.other_plugin",
  noModelKey: "here.no_model_key",
  offline: "here.offline",
} as const;

export const statusInWords = ({ state }: HostStatus) => t(STATUS[state]);

/** The same in a word or two, for a list. */
export function shortStatus(computer: ThisComputer): string {
  const state = computer.state === "host" ? computer.host.status().state : computer.state;
  if (state === "ready" || state === "joined") return t("here.ready");
  return state === "starting" ? t("here.starting") : t("here.not_ready");
}
