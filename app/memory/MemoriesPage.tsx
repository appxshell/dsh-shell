// All that the person's agents remember: about them, in each Bot's role, and in the notes of each space.

import type { Memory } from "@appxshell/dsh-protocol/dsh";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Card, Icon, ListGroup, ListRow, Skeleton, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { pages } from "../home/places";
import { Section } from "../home/Section";
import { Entries } from "./Entries";
import { ABOUT_THE_PERSON, isBots, isSpaces, memoriesOf, memoryName } from "./memories";

export function MemoriesPage(props: { followed: Followed; onBack: () => void }) {
  // It stays the same for as long as the page is there.
  const { followed } = props;
  const { all, entries, trouble } = memoriesOf(followed);
  const some = (which: (card: string) => boolean) => (all() ?? []).filter(({ card }) => which(card));
  return (
    <Page title={t("memory.title")} onBack={props.onBack}>
      <Column testID="memories">
        <If when={followed.trouble() === undefined ? trouble() : undefined}>
          {(why) => (
            <View accessibilityLiveRegion="polite">
              <Text tone="destructive">{inWords(why())}</Text>
            </View>
          )}
        </If>
        <If when={all() !== undefined} else={<Skeleton lines={3} />}>
          <Section testID="about-you" title={t("memory.about_you")} about={t("memory.about_you_means")}>
            <Entries
              card={ABOUT_THE_PERSON}
              name={t("memory.about_you")}
              entries={entries(ABOUT_THE_PERSON)}
              none={t("memory.about_you_none")}
              disabled={followed.trouble() !== undefined}
            />
          </Section>
          <Section title={t("memory.bots")} about={t("memory.bots_mean")}>
            <Kept followed={followed} memories={some(isBots)} label={t("memory.bots")} none={t("memory.bots_none")} />
          </Section>
          <Section title={t("memory.spaces")} about={t("memory.spaces_mean")}>
            <Kept
              followed={followed}
              memories={some(isSpaces)}
              label={t("memory.spaces")}
              none={t("memory.spaces_none")}
            />
          </Section>
        </If>
      </Column>
    </Page>
  );
}

function Kept(props: { followed: Followed; memories: Memory[]; label: string; none: string }) {
  return (
    <If when={props.memories.length > 0} else={<Text tone="muted">{props.none}</Text>}>
      <Card>
        <ListGroup accessibilityLabel={props.label}>
          <Each of={props.memories} key={({ card }) => card}>
            {(memory) => (
              <ListRow
                title={memoryName(props.followed, memory().card)}
                subtitle={t("memory.count", { count: String(memory().entries.length) })}
                trailing={<Icon name="chevron-right" tone="muted" />}
                onPress={() => pages.push({ name: "memory", card: memory().card })}
              />
            )}
          </Each>
        </ListGroup>
      </Card>
    </If>
  );
}
