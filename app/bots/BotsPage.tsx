// Who works for the person beside their SuperAgent: the Bots that they have made, and those that come with the app.

import type { Bot } from "@appxshell/dsh-protocol/dsh";
import { t } from "nsh/i18n";
import { Button, Card, Collapsible, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Column, Page } from "../home/Page";
import { pages, speakIn } from "../home/places";
import { Section } from "../home/Section";
import { botName, coversOf } from "../spaces/bots";
import { DEFAULT_SPACE } from "../spaces/SpaceList";

export function BotsPage(props: { followed: Followed; onBack: () => void }) {
  const some = (which: (bot: Bot) => boolean) => props.followed.bots().filter(which);
  const own = () => some(({ builtIn, archived }) => !builtIn && !archived);
  const putAway = () => some(({ archived }) => archived);
  return (
    <Page title={t("bots.title")} onBack={props.onBack}>
      <Column testID="bots">
        <Section title={t("bots.own")} about={t("bots.own_means")}>
          <If when={own().length > 0}>
            <BotList followed={props.followed} bots={own()} label={t("bots.own")} />
          </If>
          <Button
            variant="primary"
            class="self-start"
            label={t("bots.new")}
            disabled={props.followed.trouble() !== undefined}
            onPress={() => speakIn(DEFAULT_SPACE, t("bots.new_beginning"))}
          />
        </Section>
        <Section title={t("bots.built_in")}>
          <BotList followed={props.followed} bots={some(({ builtIn }) => builtIn)} label={t("bots.built_in")} />
        </Section>
        <If when={putAway().length > 0}>
          <Collapsible testID="put-away" title={t("bots.put_away_count", { count: String(putAway().length) })}>
            <BotList
              followed={props.followed}
              bots={putAway()}
              label={t("bots.put_away_count", { count: String(putAway().length) })}
            />
          </Collapsible>
        </If>
      </Column>
    </Page>
  );
}

function BotList(props: { followed: Followed; bots: Bot[]; label: string }) {
  return (
    <Card>
      <ListGroup accessibilityLabel={props.label}>
        <Each of={props.bots} key={({ id }) => id}>
          {(bot) => (
            <ListRow
              title={botName(props.followed, bot().id)}
              trailing={<Icon name="chevron-right" tone="muted" />}
              onPress={() => pages.push({ name: "bot", id: bot().id })}
            >
              <Text role="label">{botName(props.followed, bot().id)}</Text>
              <Text role="detail" tone="muted">
                {coversOf(bot())}
              </Text>
            </ListRow>
          )}
        </Each>
      </ListGroup>
    </Card>
  );
}
