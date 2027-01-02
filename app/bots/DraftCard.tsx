// A Bot that the SuperAgent has drafted, where it did so in the conversation. There is no such Bot until the person saves it.

import type { BotDraft } from "@appxshell/dsh-protocol/dsh";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Badge, Button, Card, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { pages } from "../home/places";
import { coversOf } from "../spaces/bots";

export function DraftCard(props: { followed: Followed; draft: BotDraft }) {
  const made = () => props.followed.bots().find(({ id }) => id === props.draft.botId);
  return (
    <Card testID="bot-draft-card" class="w-full max-w-4/5 items-start gap-3 self-start p-(--space-container)">
      <View class="gap-1 self-stretch">
        <View class="flex-row items-center gap-2">
          <Text role="label" class="min-w-0 flex-1">
            {made()?.card?.name ?? props.draft.name}
          </Text>
          <Badge
            label={t(made() === undefined ? "bots.draft" : "bots.made")}
            tone={made() === undefined ? "neutral" : "success"}
          />
        </View>
        <Text tone="muted">{made() === undefined ? props.draft.covers : coversOf(made()!)}</Text>
      </View>
      <If
        when={made()}
        else={
          <Button
            variant="primary"
            label={t("bots.look_over")}
            onPress={() => pages.push({ name: "bot-draft", draft: props.draft })}
          />
        }
      >
        {(bot) => <Button label={t("bots.open")} onPress={() => pages.push({ name: "bot", id: bot().id })} />}
      </If>
    </Card>
  );
}
