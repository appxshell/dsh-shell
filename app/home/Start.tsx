// What the window shows: the app on the computer that the person uses, or what there is to do until there is one.

import { platform, signal } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link-nsh";
import { Button, Text } from "xshell-ui";

import { current, joined, pick } from "../computers/current";
import { failureInWords } from "../computers/failures";
import { FirstStart } from "../computers/FirstStart";
import { PairComputer } from "../computers/PairComputer";
import { briefly } from "../computers/presence";
import { resume, stopUsingThisComputer, thisComputer, unanswered, useThisComputer } from "../computers/this-computer";
import { CAN_HOST } from "../connection/here";
import { linked } from "../connection/link";
import { Finding, Here } from "../setup/Here";
import { Front } from "./Front";
import { Shell } from "./Shell";

const SYSTEMS: Record<string, string> = {
  android: "Android",
  ios: "iOS",
  linux: "Linux",
  macos: "macOS",
  windows: "Windows",
};

const startFailure = signal("");

/** Starts this device, so that the computers it is paired with can be reached, and the host if it has one. */
export async function start() {
  try {
    await Link.start({ name: `DSH Shell on ${SYSTEMS[platform.os] ?? platform.os}` });
  } catch (error) {
    startFailure.set(failureInWords(error));
  }
  await resume();
}

export function Start() {
  const at = () => current()?.at;
  return (
    <If when={at() === "here"} else={<Elsewhere />}>
      <ThisOne />
    </If>
  );
}

function Elsewhere() {
  const id = () => {
    const now = current();
    return now?.at === "joined" ? now.id : undefined;
  };
  return (
    <If
      when={id() === undefined}
      else={
        <Each of={joined().filter((host) => host.id === id())} key={(host) => host.id}>
          {(host) => <Joined host={host()} />}
        </Each>
      }
    >
      {/* Only a desktop has to ask, and someone who has answered has said enough. */}
      <If when={unanswered()} else={<Pair />}>
        <Front testID="first-start" title="DSH Shell" text={t("first.what")}>
          <FirstStart />
          <About />
        </Front>
      </If>
    </If>
  );
}

function Joined(props: { host: JoinedHost }) {
  const { id } = props.host;
  return (
    <Shell
      computer={{
        id,
        name: () => props.host.name,
        state: () => ({ text: briefly(props.host.presence), well: props.host.presence.state === "online" }),
        connection: linked(id),
      }}
    />
  );
}

function Pair() {
  return (
    <Front testID="first-pair" title="DSH Shell" text={t("first.what")}>
      <Text tone="muted">{t("pair.how")}</Text>
      <If when={startFailure() === ""} else={<Text tone="destructive">{startFailure()}</Text>}>
        <PairComputer onPaired={({ id }) => pick(id)} />
      </If>
      <If when={CAN_HOST}>
        <Button variant="ghost" label={t("here.use")} onPress={useThisComputer} />
      </If>
      <About />
    </Front>
  );
}

/** The computer that the app runs on. */
function ThisOne() {
  const failure = () => {
    const now = thisComputer();
    return now.state === "failed" ? now.why : undefined;
  };
  const host = () => {
    const now = thisComputer();
    return now.state === "host" ? now.host : undefined;
  };
  /** The id of the program that is the host here in the app's place. */
  const besides = () => {
    const now = thisComputer();
    return now.state === "joined" ? now.id : undefined;
  };
  return (
    <>
      <If when={thisComputer().state === "starting"}>
        <Finding />
      </If>
      <If when={failure()}>
        {(why) => (
          <Front testID="failed" title={t("here.failed_title")} text={t("here.failed", { why: why() })}>
            <Button variant="primary" label={t("here.again")} onPress={useThisComputer} />
            <Button variant="ghost" label={t("first.another")} onPress={stopUsingThisComputer} />
          </Front>
        )}
      </If>
      <If when={host()}>{(running) => <Here host={running()} />}</If>
      <If when={besides()}>
        {(id) => (
          <Shell
            computer={{
              id: "here",
              name: () => t("here.title"),
              state: () => ({ text: t("here.ready"), well: true }),
              connection: linked(id()),
            }}
          />
        )}
      </If>
    </>
  );
}

const About = () => (
  <Text role="detail" tone="muted" class="text-center">
    {t("about")}
  </Text>
);
