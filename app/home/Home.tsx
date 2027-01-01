// The one screen so far: pairing with a computer, and what the server on the one picked has.

import { platform, Scroll, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link-nsh";
import { Text } from "xshell-ui";

import { ComputerList } from "../computers/ComputerList";
import { failureInWords } from "../computers/failures";
import { PairComputer } from "../computers/PairComputer";
import { PresenceBadge } from "../computers/PresenceBadge";
import { linked } from "../connection/link";
import { Overview } from "./Overview";

const SYSTEMS: Record<string, string> = {
  android: "Android",
  ios: "iOS",
  linux: "Linux",
  macos: "macOS",
  windows: "Windows",
};

const joined = await Link.hosts();
const picked = signal("");
const startFailure = signal("");

const current = () => joined().find((host) => host.id === picked()) ?? joined()[0];
const pick = (host: JoinedHost) => picked.set(host.id);

/** Starts this device, so that the computers it is paired with can be reached. */
export async function start() {
  try {
    await Link.start({ name: `DSH Shell on ${SYSTEMS[platform.os] ?? platform.os}` });
  } catch (error) {
    startFailure.set(failureInWords(error));
  }
}

export function Home() {
  return (
    <Scroll class="bg-background flex-1">
      <View class="w-full max-w-xl gap-6 self-center p-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <Text role="headline" headingLevel={1}>
          DSH Shell
        </Text>
        <Each of={joined().filter((host) => host.id === current()?.id)} key={(host) => host.id}>
          {(host) => (
            <View class="gap-6">
              <View class="flex-row flex-wrap items-center justify-between gap-2">
                <Text role="title" headingLevel={2}>
                  {host().name}
                </Text>
                <PresenceBadge testID="status" presence={host().presence} />
              </View>
              <Overview server={linked(host().id)} />
            </View>
          )}
        </Each>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("computers.title")}
          </Text>
          <Text tone="muted">{t("pair.how")}</Text>
          <If when={startFailure() === ""} else={<Text tone="destructive">{startFailure()}</Text>}>
            <PairComputer onPaired={pick} />
          </If>
          <If when={joined().length > 0}>
            <ComputerList computers={joined()} selected={current()?.id} onSelect={pick} />
          </If>
        </View>
        <Text role="caption" tone="muted">
          {t("about")}
        </Text>
      </View>
    </Scroll>
  );
}
