// One deliverable: what it looks like, in any version, and what the person can do with it.

import { computed, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Select, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Page } from "../home/Page";
import { speakIn } from "../home/places";
import { COLUMN } from "../home/room";
import { nameIn } from "../spaces/SpaceList";
import { title } from "../tasks/TaskList";
import { type Deliverable, deliverablesOf, type Version } from "./deliverables";
import { TooLarge } from "./files";
import { Preview } from "./Preview";
import { CAN_SAVE, save } from "./save";
import { inLocalTime } from "./time";

export function DeliverablePage(props: { followed: Followed; url: string; onBack: () => void }) {
  const { followed } = props;
  const picked = signal(props.url);
  const deliverable = computed(() =>
    deliverablesOf(followed.tasks()).find(({ versions }) => versions.some(({ url }) => url === props.url)),
  );
  const version = computed(() => deliverable()?.versions.find(({ url }) => url === picked()));
  return (
    <Page testID="deliverable" title={version()?.name ?? ""} onBack={props.onBack}>
      <If when={deliverable()}>
        {(there) => (
          <About followed={followed} deliverable={there()} url={picked()} onPick={(url) => picked.set(url)} />
        )}
      </If>
      {/* Another version is another file, which begins at its own start. */}
      <Each of={version() === undefined ? [] : [version() as Version]} key={({ url }) => url}>
        {(one) => <Preview host={followed.host} version={one()} />}
      </Each>
    </Page>
  );
}

type AboutProps = { followed: Followed; deliverable: Deliverable; url: string; onPick: (url: string) => void };

/** Which version it is, where it came from, and what can be done with it. */
function About(props: AboutProps) {
  const { followed } = props;
  const result = signal<{ text: string; failed: boolean } | undefined>(undefined);
  const version = () =>
    props.deliverable.versions.find(({ url }) => url === props.url) ?? props.deliverable.versions[0];
  const origin = () => {
    const task = followed.tasks().find(({ id }) => id === version().taskId);
    const place = nameIn(followed, props.deliverable.spaceId);
    // A space is often called what was first asked in it.
    const isNamed = task !== undefined && title(task) !== place;
    return isNamed ? t("deliverables.origin", { place, task: title(task) }) : place;
  };
  const items = () => props.deliverable.versions.map((one) => ({ value: one.url, label: versionInWords(one) }));

  const change = () => {
    const draft = t("deliverables.about", { name: version().name, number: String(version().number) });
    speakIn(props.deliverable.spaceId, draft);
  };
  const download = async () => {
    result.set(undefined);
    try {
      if (await save(followed.host, version())) result.set({ text: t("deliverables.saved"), failed: false });
    } catch (error) {
      const text = error instanceof TooLarge ? t("deliverables.too_large_to_save") : inWords(error);
      result.set({ text: t("deliverables.not_saved", { why: text }), failed: true });
    }
  };
  return (
    <View class="border-border border-b px-4 py-3">
      <View class={COLUMN + " gap-3"}>
        <View class="gap-1">
          <If when={version().description !== ""}>
            <Text>{version().description}</Text>
          </If>
          <Text role="caption" tone="muted">
            {origin()}
          </Text>
        </View>
        <View class="flex-row flex-wrap items-center gap-2">
          <If
            when={items().length > 1}
            else={
              <Text role="caption" tone="muted" class="flex-1">
                {inLocalTime(version().deliveredAt)}
              </Text>
            }
          >
            <Select
              testID="version"
              class="min-w-48 flex-1"
              accessibilityLabel={t("deliverables.which_version")}
              items={items()}
              value={props.url}
              onChange={({ value }) => value !== null && props.onPick(value)}
            />
          </If>
          <If when={CAN_SAVE}>
            <Button label={t("deliverables.save")} disabled={followed.trouble() !== undefined} onPress={download} />
          </If>
          <Button variant="primary" label={t("deliverables.change")} onPress={change} />
        </View>
        <If when={result()}>
          {(said) => (
            <View accessibilityLiveRegion="polite">
              <Text role="caption" tone={said().failed ? "destructive" : "muted"}>
                {said().text}
              </Text>
            </View>
          )}
        </If>
      </View>
    </View>
  );
}

const versionInWords = ({ number, deliveredAt }: Version) =>
  `${t("deliverables.version", { number: String(number) })} · ${inLocalTime(deliveredAt)}`;
