// What a space says while nothing was said in it: in the default one, a greeting and a few things to ask for.

import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import { Card, ListGroup, ListRow, Text } from "xshell-ui";

import { Mark } from "../home/Mark";
import { COLUMN } from "../home/room";
import { DEFAULT_SPACE } from "./SpaceList";

const EXAMPLES = ["talk.example.look_up", "talk.example.tidy", "talk.example.prepare", "talk.example.what"] as const;

/** A press on one of the things puts it where the person writes, for them to change and send. */
export function Greeting(props: { id: string; onPick: (text: string) => void }) {
  const examples = () => (props.id === DEFAULT_SPACE ? EXAMPLES : (["talk.example.what"] as const));
  return (
    <Scroll class="flex-1" contentClass="grow justify-center p-4" keyboardShouldPersistTaps="handled">
      <View class={COLUMN + " items-center gap-6 py-4"}>
        <View class="max-w-100 items-center gap-3">
          <Mark size={32} />
          <Text role="headline" headingLevel={2} class="text-center">
            {t(props.id === DEFAULT_SPACE ? "talk.greeting" : "talk.greeting_space")}
          </Text>
          <Text tone="muted" class="text-center">
            {t("talk.empty")}
          </Text>
        </View>
        <Card class="w-full max-w-120">
          <ListGroup accessibilityLabel={t("talk.examples")}>
            <Each of={examples()}>
              {(example) => <ListRow title={t(example())} onPress={() => props.onPick(t(example()))} />}
            </Each>
          </ListGroup>
        </Card>
      </View>
    </Scroll>
  );
}
