// What the app opens with: what the computer that is picked has, and the computers there are to pick from.

import { platform, Scroll, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link-nsh";
import { Button, Text } from "xshell-ui";

import { ComputerList } from "../computers/ComputerList";
import { failureInWords } from "../computers/failures";
import { FirstStart } from "../computers/FirstStart";
import { PairComputer } from "../computers/PairComputer";
import { PresenceBadge } from "../computers/PresenceBadge";
import {
  isThisComputer,
  resume,
  stopUsingThisComputer,
  thisComputer,
  unanswered,
  useThisComputer,
} from "../computers/this-computer";
import { CAN_HOST } from "../connection/here";
import { linked } from "../connection/link";
import { AppSettings } from "../desktop/AppSettings";
import { Here, shortStatus } from "./Here";
import { Overview } from "./Overview";

const SYSTEMS: Record<string, string> = {
  android: "Android",
  ios: "iOS",
  linux: "Linux",
  macos: "macOS",
  windows: "Windows",
};

const hosts = await Link.hosts();
/** The joined host that the person picked; without one, this computer if its dsh is used, otherwise the first. */
const picked = signal("");
const startFailure = signal("");

const joined = () => hosts().filter(({ id }) => !isThisComputer(id));
const here = () => thisComputer().state !== "unused";
const current = () => joined().find((host) => host.id === picked()) ?? (here() ? undefined : joined()[0]);
const pick = (host: JoinedHost) => picked.set(host.id);
/** Someone who has paired with a computer before has said enough. */
const asking = () => unanswered() && !here() && joined().length === 0;

/** Starts this device, so that the computers it is paired with can be reached, and the host if it has one. */
export async function start() {
  try {
    await Link.start({ name: `DSH Shell on ${SYSTEMS[platform.os] ?? platform.os}` });
  } catch (error) {
    startFailure.set(failureInWords(error));
  }
  await resume();
}

export function Home() {
  return (
    <Scroll class="bg-background flex-1" keyboardShouldPersistTaps="handled">
      <View class="w-full max-w-xl gap-6 self-center p-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <Text role="headline" headingLevel={1}>
          DSH Shell
        </Text>
        <If when={asking()} else={<Computers />}>
          <FirstStart />
        </If>
        <Text role="caption" tone="muted">
          {t("about")}
        </Text>
      </View>
    </Scroll>
  );
}

function Computers() {
  return (
    <View class="gap-6">
      <If when={here() && current() === undefined}>
        <Here computer={thisComputer()} />
      </If>
      <Each of={joined().filter((host) => host.id === current()?.id)} key={(host) => host.id}>
        {(host) => (
          <View class="gap-6">
            <View class="flex-row flex-wrap items-center justify-between gap-2">
              <Text role="title" headingLevel={2}>
                {host().name}
              </Text>
              <PresenceBadge testID="status" presence={host().presence} />
            </View>
            <Overview host={linked(host().id)} />
          </View>
        )}
      </Each>
      <View class="gap-2">
        <Text role="title" headingLevel={2}>
          {t("computers.title")}
        </Text>
        <If when={joined().length > 0 || here()}>
          <ComputerList
            here={
              here()
                ? {
                    status: shortStatus(thisComputer()),
                    selected: current() === undefined,
                    onSelect: () => picked.set(""),
                    onRemove: stopUsingThisComputer,
                  }
                : undefined
            }
            computers={joined()}
            selected={current()?.id}
            onSelect={pick}
          />
        </If>
        <If when={CAN_HOST && !here()}>
          <Button label={t("here.use")} onPress={useThisComputer} />
        </If>
        <Text tone="muted">{t("pair.how")}</Text>
        <If when={startFailure() === ""} else={<Text tone="destructive">{startFailure()}</Text>}>
          <PairComputer onPaired={pick} />
        </If>
      </View>
      <If when={CAN_HOST}>
        <AppSettings />
      </If>
    </View>
  );
}
