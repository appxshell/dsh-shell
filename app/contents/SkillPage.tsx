// Writing a skill for a space, or changing one.

import type { Skill } from "@appxshell/dsh-protocol/dsh";
import { Scroll, signal, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { Button, Field, FieldDescription, FieldLabel, Input, Text, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { PageHeader } from "../home/PageHeader";
import { saveSkill, whyNot } from "./contents";

export function SkillPage(props: { followed: Followed; id: string; skill?: Skill; onBack: () => void }) {
  const { host, trouble } = props.followed;
  const known = props.skill;
  const title = signal(known?.title ?? "");
  const description = signal(known?.description ?? "");
  const instructions = signal(known?.instructions ?? "");
  const failure = signal("");
  const heading = () => t(known === undefined ? "contents.add_skill" : "contents.change_skill");
  const complete = () => [title(), description(), instructions()].every((text) => text.trim() !== "");

  const save = async () => {
    failure.set("");
    try {
      await saveSkill(host, props.id, {
        id: known?.id ?? "",
        title: title().trim(),
        description: description().trim(),
        instructions: instructions(),
      });
      props.onBack();
    } catch (error) {
      failure.set(whyNot(error));
    }
  };
  return (
    <NavPage title={heading()} header={<PageHeader title={heading()} onBack={props.onBack} />}>
      <Scroll
        testID="skill"
        class="bg-background flex-1"
        contentClass="gap-5 p-4"
        keyboardShouldPersistTaps="handled"
        style={{ paddingBottom: "env(keyboard-inset-height)" }}
      >
        <Field>
          <FieldLabel>{t("contents.name")}</FieldLabel>
          <Input testID="name" value={title()} onChange={({ value }) => title.set(value)} />
        </Field>
        <Field>
          <FieldLabel>{t("contents.when")}</FieldLabel>
          <Input testID="when" value={description()} onChange={({ value }) => description.set(value)} />
          <FieldDescription>{t("contents.when_means")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel>{t("contents.what_to_do")}</FieldLabel>
          <Textarea
            testID="what"
            minRows={8}
            maxRows={24}
            value={instructions()}
            onChange={({ value }) => instructions.set(value)}
          />
        </Field>
        <If when={failure() !== ""}>
          <View accessibilityLiveRegion="polite">
            <Text tone="destructive">{failure()}</Text>
          </View>
        </If>
        <Button
          variant="primary"
          label={t("contents.save")}
          disabled={!complete() || trouble() !== undefined}
          onPress={save}
        />
      </Scroll>
    </NavPage>
  );
}
