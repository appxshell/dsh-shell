// One Bot: what it is there for, what to ask it, where it works, and what it has learned. The person's own can be changed.

import type { Bot } from "@appxshell/dsh-protocol/dsh";
import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { openSpace, pages, speakIn } from "../home/places";
import { Section } from "../home/Section";
import { ofBot } from "../memory/memories";
import { botName, coversOf, examplesOf } from "../spaces/bots";
import { DEFAULT_SPACE, spaceName } from "../spaces/SpaceList";
import { archive, draftOf } from "./roster";

export function BotPage(props: { followed: Followed; id: string; onBack: () => void }) {
  const bot = () => props.followed.bots().find(({ id }) => id === props.id);
  return (
    <Page title={botName(props.followed, props.id)} onBack={props.onBack}>
      <Column testID="bot">
        <If when={bot()}>{(there) => <About followed={props.followed} bot={there()} />}</If>
      </Column>
    </Page>
  );
}

function About(props: { followed: Followed; bot: Bot }) {
  const spaces = () =>
    (props.followed.spaces() ?? []).filter(({ leadBotId, memberBotIds }) =>
      [leadBotId, ...memberBotIds].includes(props.bot.id),
    );
  return (
    <>
      <Text>{coversOf(props.bot)}</Text>
      <If when={props.bot.archived}>
        <Text tone="muted">{t("bots.is_put_away")}</Text>
      </If>
      <If when={examplesOf(props.bot).length > 0 && !props.bot.archived}>
        <Section title={t("bots.examples")} about={t("bots.examples_mean")}>
          <Card>
            <ListGroup accessibilityLabel={t("bots.examples")}>
              <Each of={examplesOf(props.bot)} key={(example) => example}>
                {(example) => <ListRow title={example()} onPress={() => speakIn(DEFAULT_SPACE, example())} />}
              </Each>
            </ListGroup>
          </Card>
        </Section>
      </If>
      <If when={props.bot.instructions !== ""}>
        <Section title={t("bots.instructions")}>
          <Card class="p-(--space-container)">
            <Text>{props.bot.instructions}</Text>
          </Card>
        </Section>
      </If>
      <If when={spaces().length > 0}>
        <Section title={t("bots.works_in")}>
          <Card>
            <ListGroup accessibilityLabel={t("bots.works_in")}>
              <Each of={spaces()} key={({ id }) => id}>
                {(space) => (
                  <ListRow
                    title={spaceName(space())}
                    subtitle={space().leadBotId === props.bot.id ? t("bots.leads") : t("bots.member")}
                    trailing={<Icon name="chevron-right" tone="muted" />}
                    onPress={() => openSpace(space().id)}
                  />
                )}
              </Each>
            </ListGroup>
          </Card>
        </Section>
      </If>
      <Card>
        <ListGroup>
          <ListRow
            title={t("bots.memory")}
            subtitle={t("bots.memory_means")}
            trailing={<Icon name="chevron-right" tone="muted" />}
            onPress={() => pages.push({ name: "memory", card: ofBot(props.bot.id) })}
          />
        </ListGroup>
      </Card>
      <If
        when={!props.bot.builtIn}
        else={
          <Button
            class="self-start"
            label={t("bots.like_it")}
            disabled={props.followed.trouble() !== undefined}
            onPress={() =>
              speakIn(DEFAULT_SPACE, t("bots.like_it_beginning", { bot: botName(props.followed, props.bot.id) }))
            }
          />
        }
      >
        <ForOwn {...props} />
      </If>
    </>
  );
}

/** What can be done with one that the person has made. */
function ForOwn(props: { followed: Followed; bot: Bot }) {
  const failure = signal("");
  const away = () => props.followed.trouble() !== undefined;
  const putAway = async (archived: boolean) => {
    failure.set("");
    try {
      await archive(props.followed.host, props.bot.id, archived);
    } catch (error) {
      failure.set(inWords(error));
    }
  };
  return (
    <View class="gap-3">
      <If when={failure() !== ""}>
        <View accessibilityLiveRegion="polite">
          <Text tone="destructive">{failure()}</Text>
        </View>
      </If>
      <View class="flex-row flex-wrap gap-2">
        <If
          when={props.bot.archived}
          else={
            <>
              <Button
                label={t("bots.change")}
                disabled={away()}
                onPress={() => pages.push({ name: "bot-draft", draft: draftOf(props.bot) })}
              />
              <Button label={t("bots.put_away")} disabled={away()} onPress={() => putAway(true)} />
            </>
          }
        >
          <Button label={t("bots.use_again")} disabled={away()} onPress={() => putAway(false)} />
        </If>
      </View>
      <If when={!props.bot.archived}>
        <Text role="detail" tone="muted">
          {t("bots.put_away_means")}
        </Text>
      </If>
    </View>
  );
}
