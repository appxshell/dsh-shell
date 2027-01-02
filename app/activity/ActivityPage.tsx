// Everything that the lead of a space did, and what the person allowed it or refused, the latest first.

import { Answer_Verdict as Verdict, ListSpaceActivityResponseSchema, type Step } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import { computed, effect, List, safeAreaInsets, signal, untracked, View } from "nsh";
import { t } from "nsh/i18n";
import { ListRow, Skeleton, Spinner, Text } from "xshell-ui";

import { type Followed, LENIENT } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { inLocalTime } from "../deliverables/time";
import { Nothing } from "../home/Nothing";
import { Page } from "../home/Page";
import { COLUMN, footInset } from "../home/room";
import { leadName, nameIn } from "../spaces/SpaceList";
import { doneInWords, nowInWords, stepInWords } from "./steps";

export function ActivityPage(props: { followed: Followed; id: string; onBack: () => void }) {
  // Both stay the same for as long as the page is there.
  const { followed, id } = props;
  const log = stepsOf(followed, id);
  const insets = safeAreaInsets();
  const now = computed(() => {
    const { working, step } = followed.work(id);
    if (!working) return undefined;
    return step === undefined ? t("talk.working") : nowInWords(step);
  });
  /** What it is at now stands above them already. */
  const done = (steps: Step[]) => {
    const { working, step } = followed.work(id);
    return working && step !== undefined ? steps.filter((one) => one.id !== step.id) : steps;
  };
  const title = () => t("activity.title", { who: leadName(followed, id) });
  return (
    <Page testID="activity" title={title()} onBack={props.onBack}>
      <If when={log.trouble() !== undefined && log.steps() === undefined}>
        <Text tone="destructive" class="p-4 text-center">
          {inWords(log.trouble())}
        </Text>
      </If>
      <If when={log.steps()} else={log.trouble() === undefined ? <Skeleton lines={4} class="m-4" /> : undefined}>
        {(steps) => (
          <If
            when={steps().length > 0 || now() !== undefined}
            else={<Nothing title={t("activity.none")} text={t("activity.none_means")} />}
          >
            <List
              class="flex-1"
              contentClass="p-4"
              each={done(steps())}
              keyExtractor={(step) => step.id}
              estimatedItemSize={56}
              onLoadMore={() => void log.readEarlier()}
              footer={<View style={{ height: footInset(insets()) }} />}
              header={
                <View class={COLUMN + " gap-2 pb-2"}>
                  <Text tone="muted" class="px-3">
                    {t("activity.means", { space: nameIn(followed, id) })}
                  </Text>
                  <If when={now()}>
                    {(what) => <ListRow testID="now" title={what()} leading={<Spinner size={14} tone="muted" />} />}
                  </If>
                </View>
              }
            >
              {(step) => (
                <View class={COLUMN}>
                  <Done step={step()} />
                </View>
              )}
            </List>
          </If>
        )}
      </If>
    </Page>
  );
}

function Done(props: { step: Step }) {
  const title = () => {
    const { verdict } = props.step;
    if (verdict === Verdict.ALLOWED) return t("activity.allowed");
    return verdict === Verdict.REFUSED ? t("activity.refused") : doneInWords(props.step);
  };
  const about = () => (props.step.verdict === Verdict.UNSPECIFIED ? props.step.about : stepInWords(props.step));
  const when = () => (props.step.at === undefined ? "" : inLocalTime(timestampMs(props.step.at)));
  const details = () => [when(), ...(props.step.failed ? [t("activity.failed")] : [])].filter((one) => one !== "");
  return (
    <ListRow testID="step" title={title()}>
      <Text role="label" numberOfLines={2}>
        {title()}
      </Text>
      <If when={about() !== ""}>
        <Text role="detail" numberOfLines={2}>
          {about()}
        </Text>
      </If>
      <Text role="caption" tone={props.step.failed ? "warning" : "muted"}>
        {details().join(" · ")}
      </Text>
    </ListRow>
  );
}

/** The latest first. Belongs to the component that calls it. */
function stepsOf({ host, work, opened }: Followed, spaceId: string) {
  const steps = signal<Step[] | undefined>(undefined);
  const trouble = signal<unknown>(undefined);
  /** Where the page after the last step begins. Empty when there is none. */
  let earlier = "";
  let readingEarlier = false;
  let latest = 0;

  const read = async (pageToken: string) => {
    const answer = await host.call("ListSpaceActivity", { spaceId, pageToken });
    return fromJson(ListSpaceActivityResponseSchema, answer, LENIENT);
  };
  const readLatest = async () => {
    latest += 1;
    const own = latest;
    try {
      const page = await read("");
      if (own !== latest) return;
      const known = steps() ?? [];
      const last = page.steps.at(-1);
      const overlap = known.findIndex(({ id }) => id === last?.id);
      steps.set(overlap < 0 ? page.steps : [...page.steps, ...known.slice(overlap + 1)]);
      if (overlap < 0) earlier = page.nextPageToken;
      trouble.set(undefined);
    } catch (error) {
      if (own === latest) trouble.set(error);
    }
  };
  // Whenever it begins something, or has nothing more to do, something else is done.
  const at = computed(() => `${opened()} ${work(spaceId).working} ${work(spaceId).step?.id ?? ""}`);
  effect(() => {
    at();
    untracked(() => void readLatest());
  });

  return {
    steps,
    trouble,
    async readEarlier() {
      if (earlier === "" || readingEarlier) return;
      readingEarlier = true;
      const from = earlier;
      try {
        const page = await read(from);
        if (earlier === from) {
          steps.set([...(steps() ?? []), ...page.steps]);
          earlier = page.nextPageToken;
        }
      } catch {
        // It is asked for again when the person scrolls there again.
      }
      readingEarlier = false;
    },
  };
}
