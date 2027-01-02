// One thing that an agent remembers, to be corrected or deleted, or one that the person adds.

import type { Memory_Entry } from "@appxshell/dsh-protocol/dsh";
import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Field, FieldDescription, FieldLabel, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { dropEntries, keepEntry, LONGEST_ENTRY, memoryName } from "./memories";

type EntryPageProps = { followed: Followed; card: string; entry?: Memory_Entry; onBack: () => void };

export function EntryPage(props: EntryPageProps) {
  // They stay the same for as long as the page is there.
  const { followed, card, entry } = props;
  const text = signal(entry?.text ?? "");
  const failure = signal("");
  const away = () => followed.trouble() !== undefined;

  const change = async (how: () => Promise<void>) => {
    failure.set("");
    try {
      await how();
      props.onBack();
    } catch (error) {
      failure.set(inWords(error));
    }
  };
  const save = () => change(() => keepEntry(followed.host, { card, entryId: entry?.id ?? "", text: text().trim() }));
  const remove = () => change(() => dropEntries(followed.host, card, entry === undefined ? [] : [entry.id]));
  return (
    <Page title={t(entry === undefined ? "memory.add" : "memory.change")} onBack={props.onBack}>
      <Column testID="memory-entry">
        <Field>
          <FieldLabel>{memoryName(followed, card)}</FieldLabel>
          <Textarea
            testID="text"
            minRows={3}
            maxRows={12}
            maxLength={LONGEST_ENTRY}
            value={text()}
            onChange={({ value }) => text.set(value)}
          />
          <FieldDescription>{t("memory.entry_means")}</FieldDescription>
        </Field>
        <If when={failure() !== ""}>
          <View accessibilityLiveRegion="polite">
            <Text tone="destructive">{failure()}</Text>
          </View>
        </If>
        <View class="flex-row flex-wrap gap-2">
          <Button
            variant="primary"
            label={t("contents.save")}
            disabled={text().trim() === "" || away()}
            onPress={save}
          />
          <If when={entry !== undefined}>
            <Button variant="destructive" label={t("memory.delete")} disabled={away()} onPress={remove} />
          </If>
        </View>
      </Column>
    </Page>
  );
}
