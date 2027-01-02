// Making a space for a matter. A name and what it is for are enough; who works there and in which folders is there for
// whoever wants to say it.

import { Scroll, signal, View } from "nsh";
import { NavPage } from "nsh/base";
import { FileDialog } from "nsh/desktop";
import { t } from "nsh/i18n";
import {
  Button,
  Card,
  CheckboxGroup,
  Collapsible,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  ListGroup,
  ListRow,
  RadioGroup,
  Text,
  Textarea,
} from "xshell-ui";

import type { Followed } from "../connection/follow";
import { PageHeader } from "../home/PageHeader";
import { openSpace } from "../home/stack";
import { bots, GENERAL } from "./bots";
import { createSpace, foldersIn, whyNotMade } from "./new-space";

export function NewSpacePage(props: { followed: Followed; onBack: () => void }) {
  // It stays the same for as long as the page is there.
  const { followed } = props;
  const { host, trouble } = followed;
  const title = signal("");
  const purpose = signal("");
  const lead = signal(GENERAL);
  const members = signal<string[]>([]);
  /** Where they are on this computer, or the ids of those that other spaces have when it is another. */
  const folders = signal<string[]>([]);
  const making = signal(false);
  const failure = signal("");
  const complete = () => title().trim() !== "" && purpose().trim() !== "";

  const make = async () => {
    if (!complete() || making()) return;
    failure.set("");
    making.set(true);
    try {
      const id = await createSpace(host, {
        title: title().trim(),
        purpose: purpose().trim(),
        leadBotId: lead(),
        memberBotIds: members().filter((member) => member !== lead()),
        folders: folders().map((value) => ({ folder: { case: host.here ? "path" : "id", value } })),
      });
      openSpace(followed, id);
    } catch (error) {
      // All that was typed stays, for another try.
      failure.set(whyNotMade(error));
      making.set(false);
    }
  };
  return (
    <NavPage title={t("new.title")} header={<PageHeader title={t("new.title")} onBack={props.onBack} />}>
      <Scroll
        testID="new-space"
        class="bg-background flex-1"
        contentClass="gap-5 p-4"
        keyboardShouldPersistTaps="handled"
        style={{ paddingBottom: "env(keyboard-inset-height)" }}
      >
        <Text tone="muted">{t("new.means")}</Text>
        <Field disabled={making()}>
          <FieldLabel>{t("contents.name")}</FieldLabel>
          <Input
            testID="name"
            placeholder={t("new.name_example")}
            value={title()}
            maxLength={80}
            onChange={({ value }) => title.set(value)}
          />
        </Field>
        <Field disabled={making()}>
          <FieldLabel>{t("new.purpose")}</FieldLabel>
          <Textarea
            testID="purpose"
            placeholder={t("new.purpose_example")}
            minRows={3}
            maxRows={12}
            value={purpose()}
            onChange={({ value }) => purpose.set(value)}
          />
          <FieldDescription>{t("new.purpose_means")}</FieldDescription>
        </Field>
        <Collapsible title={t("new.more")} testID="more">
          <View class="gap-6 pt-3">
            <View class="gap-2">
              <Text role="label">{t("new.lead")}</Text>
              <Text tone="muted">{t("new.lead_means")}</Text>
              <RadioGroup
                testID="lead"
                accessibilityLabel={t("new.lead")}
                items={bots()}
                value={lead()}
                disabled={making()}
                onChange={({ value }) => lead.set(value)}
              />
            </View>
            <View class="gap-2">
              <Text role="label">{t("new.members")}</Text>
              <Text tone="muted">{t("new.members_mean")}</Text>
              <CheckboxGroup
                testID="members"
                accessibilityLabel={t("new.members")}
                items={bots().filter(({ value }) => value !== lead())}
                value={members().filter((member) => member !== lead())}
                disabled={making()}
                onChange={({ value }) => members.set(value)}
              />
            </View>
            <View class="gap-2">
              <Text role="label">{t("new.folders")}</Text>
              <If
                when={host.here}
                else={
                  <KnownFolders
                    followed={followed}
                    picked={folders()}
                    disabled={making()}
                    onPick={(ids) => folders.set(ids)}
                  />
                }
              >
                <FoldersHere
                  picked={folders()}
                  disabled={making()}
                  onPick={(paths) => folders.set(paths)}
                  onFailure={(error) => failure.set(whyNotMade(error))}
                />
              </If>
            </View>
          </View>
        </Collapsible>
        <If when={failure() !== ""}>
          <View accessibilityLiveRegion="polite">
            <Text testID="failure" tone="destructive">
              {failure()}
            </Text>
          </View>
        </If>
        <Button
          variant="primary"
          label={t("new.make")}
          busy={making()}
          disabled={!complete() || trouble() !== undefined}
          onPress={() => void make()}
        />
      </Scroll>
    </NavPage>
  );
}

interface FoldersProps {
  picked: string[];
  disabled: boolean;
  onPick: (picked: string[]) => void;
}

/** On the computer itself, the system's own dialog picks them. */
function FoldersHere(props: FoldersProps & { onFailure: (error: unknown) => void }) {
  const pick = async () => {
    try {
      const more = await FileDialog.openFolders({ title: t("new.add_folder") });
      props.onPick([...new Set([...props.picked, ...more])]);
    } catch (error) {
      props.onFailure(error);
    }
  };
  return (
    <>
      <Text tone="muted">{t("new.folders_mean")}</Text>
      <If when={props.picked.length > 0}>
        <Card>
          <ListGroup accessibilityLabel={t("new.folders")}>
            <Each of={props.picked} key={(path) => path}>
              {(path) => (
                <ListRow
                  title={
                    path()
                      .split(/[/\\]/)
                      .findLast((part) => part !== "") ?? path()
                  }
                  subtitle={path()}
                  trailing={
                    <Button
                      variant="ghost"
                      label={t("computers.remove")}
                      accessibilityLabel={t("contents.remove", { what: path() })}
                      disabled={props.disabled}
                      onPress={() => props.onPick(props.picked.filter((one) => one !== path()))}
                    />
                  }
                />
              )}
            </Each>
          </ListGroup>
        </Card>
      </If>
      <View class="flex-row">
        <Button label={t("new.add_folder")} disabled={props.disabled} onPress={() => void pick()} />
      </View>
    </>
  );
}

/** From another device, only those that a space works in already, by their names. */
function KnownFolders(props: FoldersProps & { followed: Followed }) {
  const known = () => foldersIn(props.followed).map(({ id, title }) => ({ value: id, label: title }));
  return (
    <>
      <Text tone="muted">{t(known().length > 0 ? "new.known_folders_mean" : "new.no_known_folders")}</Text>
      <If when={known().length > 0}>
        <CheckboxGroup
          testID="folders"
          accessibilityLabel={t("new.folders")}
          items={known()}
          value={props.picked}
          disabled={props.disabled}
          onChange={({ value }) => props.onPick(value)}
        />
      </If>
    </>
  );
}
