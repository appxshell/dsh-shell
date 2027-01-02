// What one Bot has learned, or the notes of one space.

import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { AlertDialog, Button, Skeleton, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { Entries } from "./Entries";
import { dropEntries, isSpaces, memoriesOf, memoryName } from "./memories";

export function MemoryPage(props: { followed: Followed; card: string; onBack: () => void }) {
  // Both stay the same for as long as the page is there.
  const { followed, card } = props;
  const { all, entries, trouble } = memoriesOf(followed);
  const asking = signal(false);
  const name = () => memoryName(followed, card);
  const clear = async () => {
    try {
      await dropEntries(
        followed.host,
        card,
        entries(card).map(({ id }) => id),
      );
    } catch (error) {
      throw new Error(inWords(error), { cause: error });
    }
  };
  return (
    <Page title={name()} onBack={props.onBack}>
      <Column testID="memory">
        <Text tone="muted">{t(isSpaces(card) ? "memory.space_means" : "memory.bot_means")}</Text>
        <If when={followed.trouble() === undefined ? trouble() : undefined}>
          {(why) => (
            <View accessibilityLiveRegion="polite">
              <Text tone="destructive">{inWords(why())}</Text>
            </View>
          )}
        </If>
        <If when={all() !== undefined} else={<Skeleton lines={3} />}>
          <Entries
            card={card}
            name={name()}
            entries={entries(card)}
            none={t(isSpaces(card) ? "memory.space_none" : "memory.bot_none")}
            disabled={followed.trouble() !== undefined}
          />
          <If when={entries(card).length > 1}>
            <Button
              variant="ghost"
              class="self-start"
              label={t("memory.clear")}
              disabled={followed.trouble() !== undefined}
              onPress={() => asking.set(true)}
            />
          </If>
        </If>
      </Column>
      <AlertDialog
        testID="clear-question"
        open={asking()}
        onOpenChange={() => asking.set(false)}
        title={t("memory.clear_question")}
        description={t("memory.clear_means", { count: String(entries(card).length) })}
        confirmLabel={t("memory.clear")}
        cancelLabel={t("computers.cancel")}
        destructive
        onConfirm={clear}
      />
    </Page>
  );
}
