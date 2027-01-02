// A space whose matter is over: putting it away, and opening it again.

import { safeAreaInsets, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { AlertDialog, Button, Panel, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { COLUMN, footInset } from "../home/room";
import { Section } from "../home/Section";
import { updateSpace } from "./new-space";
import { nameIn } from "./SpaceList";

type PutAwayProps = { followed: Followed; id: string };

/** What there is of a space that is put away, in place of what could be done in it. */
export function PutAwayNote(props: PutAwayProps) {
  const opening = signal(false);
  const failure = signal("");
  const open = async () => {
    failure.set("");
    opening.set(true);
    try {
      await updateSpace(props.followed.host, { spaceId: props.id, archived: false });
    } catch (error) {
      failure.set(inWords(error));
    }
    opening.set(false);
  };
  return (
    <View testID="is-put-away" class="gap-2">
      <Text tone="muted">{t("put_away.note")}</Text>
      <If when={failure() !== ""}>
        <Text tone="destructive">{failure()}</Text>
      </If>
      <View class="flex-row">
        <Button
          variant="primary"
          label={t("put_away.open_again")}
          busy={opening()}
          disabled={props.followed.trouble() !== undefined}
          onPress={() => void open()}
        />
      </View>
    </View>
  );
}

/** The same where the person would write otherwise. */
export function PutAwayFoot(props: PutAwayProps) {
  const insets = safeAreaInsets();
  return (
    <Panel edge="bottom">
      <View class="px-4 pt-3" style={{ paddingBottom: 12 + footInset(insets()) }}>
        <View class={COLUMN}>
          <PutAwayNote {...props} />
        </View>
      </View>
    </Panel>
  );
}

export function PutAway(props: PutAwayProps) {
  const asking = signal(false);
  const putAway = async () => {
    try {
      await updateSpace(props.followed.host, { spaceId: props.id, archived: true });
    } catch (error) {
      throw new Error(inWords(error), { cause: error });
    }
  };
  return (
    <Section title={t("put_away.title")} about={t("put_away.means")}>
      <View class="flex-row">
        <Button
          label={t("put_away.do")}
          disabled={props.followed.trouble() !== undefined}
          onPress={() => asking.set(true)}
        />
      </View>
      <AlertDialog
        testID="put-away-question"
        open={asking()}
        onOpenChange={() => asking.set(false)}
        title={t("put_away.question", { space: nameIn(props.followed, props.id) })}
        description={t("put_away.question_means")}
        confirmLabel={t("put_away.confirm")}
        cancelLabel={t("computers.cancel")}
        onConfirm={putAway}
      />
    </Section>
  );
}
