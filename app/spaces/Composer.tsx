// Where the person writes in a space. After an "@" it offers whom they can name.

import { computed, effect, type InputRef, keymap, linkedSignal, Scroll, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Icon, ListGroup, ListRow, Panel, Textarea } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { SPACES } from "../home/icons";
import { COLUMN } from "../home/room";
import { draftOf, setDraft } from "./drafts";
import { begunAt, matching, type Named, namedIn, writtenTo } from "./mentions";

type ComposerProps = {
  followed: Followed;
  id: string;
  /** What is kept clear below it. */
  inset: number;
  inputRef: (input: InputRef) => void;
  /** `bots` are those that it is for, when it isn't for the lead. */
  onSay: (text: string, bots: string[]) => void;
};

export function Composer(props: ComposerProps) {
  // It stays the same for as long as the page is there.
  const { followed, id } = props;
  let input: InputRef | undefined;
  const draft = () => draftOf(id);
  const canSay = () => followed.trouble() === undefined && draft().trim() !== "";
  const say = () => {
    if (!canSay()) return;
    const text = draft().trim();
    props.onSay(text, writtenTo(namedIn(followed, id), text));
    setDraft(id, "");
  };

  /** Where the caret is, or nothing while something is selected. */
  const caret = signal<number | undefined>(undefined);
  const focused = signal(false);
  /** An input method needs the keys then. */
  const composing = signal(false);
  /** The "@" at which the person wanted no names. */
  const unwanted = signal(-1);
  const begun = computed(() => {
    const at = caret();
    const name = at === undefined ? undefined : begunAt(draft(), at);
    return name?.at === unwanted() ? undefined : name;
  });
  const lead = () => followed.spaces()?.find((space) => space.id === id)?.leadBotId;
  const offered = computed(() => {
    const name = begun()?.name;
    return name === undefined
      ? []
      : matching(
          namedIn(followed, id).filter((one) => one.id !== lead()),
          name,
        );
  });
  /** The first again whenever others are offered. */
  const picked = linkedSignal(() => (offered(), 0));
  const pick = (one: Named | undefined) => {
    const [name, end] = [begun(), caret()];
    if (one === undefined || name === undefined || end === undefined) return;
    input?.setSelection(name.at, end);
    input?.insertText(`@${one.name} `);
    input?.focus();
  };
  const move = (by: number) => picked.set((picked() + by + offered().length) % offered().length);
  effect(() => {
    if (offered().length === 0 || !focused() || composing()) return;
    const keys = { when: "always" } as const;
    keymap.bind({ up: () => move(-1), down: () => move(1) }, { ...keys, repeat: true });
    keymap.bind({ enter: () => pick(offered()[picked()]), tab: () => pick(offered()[picked()]) }, keys);
    keymap.bind("escape", () => unwanted.set(begun()?.at ?? -1), keys);
  });

  return (
    <Panel edge="bottom">
      <View class="gap-2 px-4 pt-3" style={{ paddingBottom: 12 + props.inset }}>
        <If when={offered().length > 0}>
          <View class={COLUMN}>
            <Scroll class="max-h-60" keyboardShouldPersistTaps="handled">
              <ListGroup testID="names" accessibilityLabel={t("talk.names")}>
                <Each of={offered()} key={({ kind, id: one }) => `${kind}/${one}`}>
                  {(one, at) => (
                    <ListRow
                      title={one().name}
                      subtitle={one().kind === "bot" ? one().about : t("talk.another_space")}
                      leading={
                        one().kind === "bot" ? (
                          <Icon name="sparkles" tone="muted" />
                        ) : (
                          <Icon paths={SPACES} tone="muted" />
                        )
                      }
                      selected={at() === picked()}
                      onPress={() => pick(one())}
                    />
                  )}
                </Each>
              </ListGroup>
            </Scroll>
          </View>
        </If>
        <View class={COLUMN + " flex-row items-end gap-2"}>
          <Textarea
            testID="draft"
            class="flex-1"
            inputRef={(ref) => {
              input = ref;
              props.inputRef(ref);
            }}
            accessibilityLabel={t("talk.message")}
            placeholder={t("talk.message")}
            submitBehavior="submit"
            returnKeyType="send"
            disabled={followed.trouble() !== undefined}
            value={draft()}
            onChange={({ value }) => setDraft(id, value)}
            onSelectionChange={({ start, end }) => caret.set(start === end ? end : undefined)}
            onCompositionChange={(event) => composing.set(event.composing)}
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            onSubmit={say}
          />
          <Button variant="primary" label={t("talk.send")} disabled={!canSay()} onPress={say} />
        </View>
      </View>
    </Panel>
  );
}
