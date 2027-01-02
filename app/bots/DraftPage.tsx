// What a Bot is to be, for the person to go over: one that the SuperAgent has drafted, or one of theirs.

import type { BotDraft } from "@appxshell/dsh-protocol/dsh";
import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Field, FieldDescription, FieldLabel, Input, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { botName } from "../spaces/bots";
import { LONGEST, MOST_EXAMPLES, save } from "./roster";

export function DraftPage(props: { followed: Followed; draft: BotDraft; onBack: () => void }) {
  // They stay the same for as long as the page is there.
  const { followed, draft } = props;
  const name = signal(draft.name);
  const covers = signal(draft.covers);
  /** One in a line. */
  const examples = signal(draft.examples.join("\n"));
  const instructions = signal(draft.instructions);
  const failure = signal("");
  const saving = signal(false);
  const isNew = !followed.bots().some(({ id }) => id === draft.botId);
  const complete = () => name().trim() !== "" && covers().trim() !== "";

  const keep = async () => {
    const wanted = name().trim();
    const given = examples()
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const isTaken = followed
      .bots()
      .some(({ id, archived }) => id !== draft.botId && !archived && botName(followed, id) === wanted);
    if (isTaken) {
      failure.set(t("bots.name_taken", { name: wanted }));
      return;
    }
    if (given.length > MOST_EXAMPLES || given.some(({ length }) => length > LONGEST.example)) {
      failure.set(t("bots.too_many_examples", { count: String(MOST_EXAMPLES), length: String(LONGEST.example) }));
      return;
    }
    failure.set("");
    saving.set(true);
    try {
      const { botId } = draft;
      await save(followed.host, {
        botId,
        name: wanted,
        covers: covers().trim(),
        examples: given,
        instructions: instructions().trim(),
      });
      props.onBack();
    } catch (error) {
      // All that was typed stays, for another try.
      failure.set(inWords(error));
      saving.set(false);
    }
  };
  return (
    <Page title={t(isNew ? "bots.new" : "bots.change")} onBack={props.onBack}>
      <Column testID="bot-draft">
        <Field disabled={saving()}>
          <FieldLabel>{t("bots.name")}</FieldLabel>
          <Input testID="name" maxLength={LONGEST.name} value={name()} onChange={({ value }) => name.set(value)} />
        </Field>
        <Field disabled={saving()}>
          <FieldLabel>{t("bots.covers")}</FieldLabel>
          <Textarea
            testID="covers"
            minRows={2}
            maxRows={6}
            maxLength={LONGEST.covers}
            value={covers()}
            onChange={({ value }) => covers.set(value)}
          />
          <FieldDescription>{t("bots.covers_mean")}</FieldDescription>
        </Field>
        <Field disabled={saving()}>
          <FieldLabel>{t("bots.instructions")}</FieldLabel>
          <Textarea
            testID="instructions"
            minRows={4}
            maxRows={20}
            maxLength={LONGEST.instructions}
            value={instructions()}
            onChange={({ value }) => instructions.set(value)}
          />
          <FieldDescription>{t("bots.instructions_mean")}</FieldDescription>
        </Field>
        <Field disabled={saving()}>
          <FieldLabel>{t("bots.examples")}</FieldLabel>
          <Textarea
            testID="examples"
            minRows={2}
            maxRows={8}
            value={examples()}
            onChange={({ value }) => examples.set(value)}
          />
          <FieldDescription>{t("bots.examples_lines")}</FieldDescription>
        </Field>
        <If when={failure() !== ""}>
          <View accessibilityLiveRegion="polite">
            <Text tone="destructive">{failure()}</Text>
          </View>
        </If>
        <Button
          variant="primary"
          class="self-start"
          label={t(isNew ? "bots.make" : "contents.save")}
          busy={saving()}
          disabled={!complete() || followed.trouble() !== undefined}
          onPress={() => void keep()}
        />
      </Column>
    </Page>
  );
}
