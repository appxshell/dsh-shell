// What a space is: its name, who works there, and in which of the person's folders. Each change counts at once.

import type { Folder, Space } from "@appxshell/dsh-protocol/dsh";
import { signal, View } from "nsh";
import { FileDialog } from "nsh/desktop";
import { t } from "nsh/i18n";
import {
  AlertDialog,
  Button,
  Card,
  CheckboxGroup,
  Field,
  FieldLabel,
  Input,
  ListGroup,
  ListRow,
  Text,
} from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Section } from "../home/Section";
import { botName, bots } from "./bots";
import { addMember, foldersIn, removeMember, updateSpace, whyNotMade } from "./new-space";

type ChangeSpaceProps = { followed: Followed; space: Space };

/** One change at a time, and why the last one didn't come about. */
function changing() {
  const busy = signal(false);
  const failure = signal("");
  const change = async (how: () => Promise<void>) => {
    if (busy()) return;
    busy.set(true);
    failure.set("");
    try {
      await how();
    } catch (error) {
      failure.set(whyNotMade(error));
    }
    busy.set(false);
  };
  return { busy, failure, change };
}

const Failure = (props: { why: string }) => (
  <If when={props.why !== ""}>
    <View accessibilityLiveRegion="polite">
      <Text testID="failure" tone="destructive">
        {props.why}
      </Text>
    </View>
  </If>
);

export function ChangeName(props: ChangeSpaceProps) {
  const { busy, failure, change } = changing();
  const typed = signal(props.space.title);
  const isOther = () => typed().trim() !== "" && typed().trim() !== props.space.title;
  const save = () => change(() => updateSpace(props.followed.host, { spaceId: props.space.id, title: typed().trim() }));
  return (
    <View class="gap-3">
      <Field disabled={busy()}>
        <FieldLabel>{t("contents.name")}</FieldLabel>
        <View class="flex-row items-center gap-2">
          <Input
            testID="space-name"
            class="flex-1"
            value={typed()}
            maxLength={80}
            onChange={({ value }) => typed.set(value)}
            onSubmit={() => void (isOther() && save())}
          />
          <Button
            label={t("change.rename")}
            busy={busy()}
            disabled={!isOther() || props.followed.trouble() !== undefined}
            onPress={() => void save()}
          />
        </View>
      </Field>
      <Failure why={failure()} />
    </View>
  );
}

export function ChangeMembers(props: ChangeSpaceProps) {
  const { busy, failure, change } = changing();
  const { host, trouble } = props.followed;
  const set = (wanted: string[]) =>
    change(async () => {
      const { id, memberBotIds: there } = props.space;
      const added = wanted.find((bot) => !there.includes(bot));
      const removed = there.find((bot) => !wanted.includes(bot));
      if (added !== undefined) await addMember(host, id, added);
      if (removed !== undefined) await removeMember(host, id, removed);
    });
  return (
    <Section
      testID="members"
      title={t("change.members")}
      about={t("change.members_mean", { bot: botName(props.space.leadBotId) })}
    >
      <CheckboxGroup
        accessibilityLabel={t("change.members")}
        items={bots().filter(({ value }) => value !== props.space.leadBotId)}
        value={props.space.memberBotIds}
        disabled={busy() || trouble() !== undefined}
        onChange={({ value }) => void set(value)}
      />
      <Failure why={failure()} />
    </Section>
  );
}

export function ChangeFolders(props: ChangeSpaceProps) {
  const { busy, failure, change } = changing();
  const { host, trouble } = props.followed;
  const leaving = signal<Folder | null>(null);
  const disabled = () => busy() || trouble() !== undefined;
  const there = () => props.space.folders;
  /** Those that other spaces have, which is all that another device can name. */
  const others = () => foldersIn(props.followed).filter(({ id }) => !there().some((folder) => folder.id === id));

  const keep = (folders: Folder[]) => folders.map(({ id }) => ({ folder: { case: "id" as const, value: id } }));
  const set = (folders: { folder: { case: "id" | "path"; value: string } }[]) =>
    updateSpace(host, { spaceId: props.space.id, folders: { folders } });
  const pick = () =>
    change(async () => {
      const paths = await FileDialog.openFolders({ title: t("new.add_folder") });
      const more = paths.map((value) => ({ folder: { case: "path" as const, value } }));
      if (more.length > 0) await set([...keep(there()), ...more]);
    });
  const remove = async () => {
    try {
      await set(keep(there().filter(({ id }) => id !== leaving()?.id)));
    } catch (error) {
      throw new Error(whyNotMade(error), { cause: error });
    }
  };
  return (
    <Section testID="folders" title={t("new.folders")} about={t("change.folders_mean")}>
      <If when={there().length > 0}>
        <Card>
          <ListGroup accessibilityLabel={t("new.folders")}>
            <Each of={there()} key={({ id }) => id}>
              {(folder) => (
                <ListRow
                  title={folder().title}
                  trailing={
                    <Button
                      variant="ghost"
                      label={t("computers.remove")}
                      accessibilityLabel={t("contents.remove", { what: folder().title })}
                      disabled={disabled()}
                      onPress={() => leaving.set(folder())}
                    />
                  }
                />
              )}
            </Each>
          </ListGroup>
        </Card>
      </If>
      <If
        when={host.here}
        else={
          <>
            <Text tone="muted">{t(others().length > 0 ? "change.known_folders_mean" : "change.no_known_folders")}</Text>
            <If when={others().length > 0}>
              <Card>
                <ListGroup accessibilityLabel={t("new.add_folder")}>
                  <Each of={others()} key={({ id }) => id}>
                    {(folder) => (
                      <ListRow
                        title={folder().title}
                        trailing={
                          <Button
                            variant="ghost"
                            label={t("change.add")}
                            accessibilityLabel={t("change.add_what", { what: folder().title })}
                            disabled={disabled()}
                            onPress={() => void change(() => set(keep([...there(), folder()])))}
                          />
                        }
                      />
                    )}
                  </Each>
                </ListGroup>
              </Card>
            </If>
          </>
        }
      >
        <View class="flex-row">
          <Button label={t("new.add_folder")} disabled={disabled()} onPress={() => void pick()} />
        </View>
      </If>
      <Failure why={failure()} />
      <AlertDialog
        testID="folder-question"
        open={leaving() !== null}
        onOpenChange={() => leaving.set(null)}
        title={t("contents.remove_question", { what: leaving()?.title ?? "" })}
        description={t("change.remove_folder_means")}
        confirmLabel={t("computers.remove")}
        cancelLabel={t("computers.cancel")}
        onConfirm={remove}
      />
    </Section>
  );
}
