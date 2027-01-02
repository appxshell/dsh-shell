// A page before there is a computer to show: nothing but what the person has to know and do next.

import { type JSX, Scroll, View } from "nsh";
import { Text } from "xshell-ui";

import { Mark } from "./Mark";

export function Front(props: { testID?: string; title: string; text?: string; children?: JSX.Element }) {
  return (
    <Scroll
      testID={props.testID}
      class="bg-background flex-1"
      contentClass="grow justify-center"
      keyboardShouldPersistTaps="handled"
      style={{ paddingBottom: "env(keyboard-inset-height)" }}
    >
      <View class="w-full max-w-110 gap-6 self-center px-6 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)]">
        <View class="items-center gap-3">
          <Mark size={40} />
          <Text role="headline" headingLevel={1} class="text-center">
            {props.title}
          </Text>
          <If when={props.text}>
            {(text) => (
              <Text tone="muted" class="text-center">
                {text()}
              </Text>
            )}
          </If>
        </View>
        {props.children}
      </View>
    </Scroll>
  );
}
