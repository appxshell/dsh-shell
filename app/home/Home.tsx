// The one screen so far: joining a server, and what the server picked has.

import { platform, Scroll, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link";
import { HostList, LinkStatus, PairDevice } from "xshell-link/ui";
import { Text } from "xshell-ui";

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

/** Starts this device, so that servers it has joined can be reached. */
export async function start() {
  try {
    await Link.start({ name: `DSH Shell on ${SYSTEMS[platform.os] ?? platform.os}` });
  } catch (error) {
    startFailure.set(error instanceof Error ? error.message : String(error));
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
                <LinkStatus testID="status" presence={host().presence} />
              </View>
              <Overview server={linked(host().id)} />
            </View>
          )}
        </Each>
        <View class="gap-2">
          <Text role="title" headingLevel={2}>
            {t("servers.title")}
          </Text>
          <Text tone="muted">{t("servers.how")}</Text>
          <If when={startFailure() === ""} else={<Text tone="destructive">{startFailure()}</Text>}>
            <PairDevice onJoined={pick} />
          </If>
          <HostList hosts={joined()} selected={current()?.id} onSelect={pick} />
        </View>
        <Text role="caption" tone="muted">
          {t("about")}
        </Text>
      </View>
    </Scroll>
  );
}
