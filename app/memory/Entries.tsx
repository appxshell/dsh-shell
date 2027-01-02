// What one memory has, each entry of which opens to be corrected or deleted, and a way to add one.

import type { Memory } from "@appxshell/dsh-protocol/dsh";
import { View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Card, Icon, ListGroup, ListRow, Text } from "xshell-ui";

import { pages } from "../home/places";

type EntriesProps = {
  card: string;
  name: string;
  entries: Memory["entries"];
  /** What is said when there are none. */
  none: string;
  /** Nothing can be changed now. */
  disabled: boolean;
};

export function Entries(props: EntriesProps) {
  return (
    <View class="gap-3">
      <If when={props.entries.length > 0} else={<Text tone="muted">{props.none}</Text>}>
        <Card>
          <ListGroup accessibilityLabel={props.name}>
            <Each of={props.entries} key={({ id }) => id}>
              {(entry) => (
                <ListRow
                  title={entry().text}
                  trailing={<Icon name="chevron-right" tone="muted" />}
                  onPress={() => pages.push({ name: "memory-entry", card: props.card, entry: entry() })}
                >
                  <Text>{entry().text}</Text>
                </ListRow>
              )}
            </Each>
          </ListGroup>
        </Card>
      </If>
      <Button
        class="self-start"
        label={t("memory.add")}
        disabled={props.disabled}
        onPress={() => pages.push({ name: "memory-entry", card: props.card })}
      />
    </View>
  );
}
