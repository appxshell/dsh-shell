// The computer that this app is the host on: what it lacks, one step after the other, and then the app.

import { computed, effect, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Spinner, Text } from "xshell-ui";

import type { Here as Host } from "../connection/here";
import { Front } from "../home/Front";
import type { Line } from "../home/HostLine";
import { Shell } from "../home/Shell";
import { Setup } from "./Setup";
import { shortStatusOf, statusInWords } from "./status";
import { missing } from "./steps";

export function Here(props: { host: Host }) {
  const { host } = props;
  const isReady = () => host.status().state === "ready";
  const lacking = computed(() => missing(host.status()));
  /** Whether the person is being led through what is missing. They can put it off, and go on later. */
  const leading = signal(true);
  effect(() => {
    // Should something be missing later, they are told and not interrupted.
    if (isReady()) leading.set(false);
  });
  /** Nobody knows yet whether anything is missing. */
  const finding = computed<boolean>((before = true) => before && host.status().state === "starting");

  const trouble = (): Line | undefined => {
    if (isReady()) return undefined;
    const goOn = { label: t("setup.go_on"), onPress: () => leading.set(true) };
    const wrong = host.status().state !== "starting";
    return { text: statusInWords(host.status()), wrong, ...(lacking() && { act: goOn }) };
  };
  return (
    <If when={!finding()} else={<Finding />}>
      <If
        when={leading() ? lacking() : undefined}
        else={
          <Shell
            computer={{
              id: "here",
              name: () => t("here.title"),
              state: () => ({ text: shortStatusOf(host.status()), well: isReady() }),
              trouble,
              connection: host.connection,
              host,
            }}
          />
        }
      >
        {(what) => (
          <Front testID="setting-up" title={t("setup.title")} text={t("setup.means")}>
            <Setup host={host} missing={what()} onLater={() => leading.set(false)} />
          </Front>
        )}
      </If>
    </If>
  );
}

/** It takes a moment to find out how this computer stands. */
export const Finding = () => (
  <Front testID="finding" title="DSH Shell">
    <View class="flex-row items-center justify-center gap-2">
      <Spinner size={12} tone="muted" />
      <Text tone="muted">{t("here.starting")}</Text>
    </View>
  </Front>
);
