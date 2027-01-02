// Where the person writes: to the lead of a space, or to the Bot that does a task. What they have begun stays until it is
// sent, by the key that it is kept under.

import { type InputRef, type JSX, safeAreaInsets, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Panel, Textarea } from "xshell-ui";

import { COLUMN, footInset } from "../home/room";
import { draftOf, setDraft } from "./drafts";

type ComposerProps = {
  /** What its draft is kept under. */
  draft: string;
  label: string;
  /** Nothing can be sent now. */
  disabled: boolean;
  onSay: (text: string) => void;
  inputRef?: (ref: InputRef) => void;
  /** Above it. */
  children?: JSX.Element;
};

export function Composer(props: ComposerProps) {
  const insets = safeAreaInsets();
  const text = () => draftOf(props.draft).trim();
  const canSay = () => !props.disabled && text() !== "";
  const say = () => {
    if (!canSay()) return;
    props.onSay(text());
    setDraft(props.draft, "");
  };
  return (
    <Panel edge="bottom">
      <View class="px-4 pt-3" style={{ paddingBottom: 12 + footInset(insets()) }}>
        <View class={COLUMN + " gap-2"}>
          {props.children}
          <View class="flex-row items-end gap-2">
            <Textarea
              testID="draft"
              class="flex-1"
              inputRef={props.inputRef}
              accessibilityLabel={props.label}
              placeholder={props.label}
              submitBehavior="submit"
              returnKeyType="send"
              disabled={props.disabled}
              value={draftOf(props.draft)}
              onChange={({ value }) => setDraft(props.draft, value)}
              onSubmit={say}
            />
            <Button variant="primary" label={t("talk.send")} disabled={!canSay()} onPress={say} />
          </View>
        </View>
      </View>
    </Panel>
  );
}
