// What a page says in the place of a list that is empty: what comes there, and where to start.

import { type JSX, View } from "nsh";
import { Text } from "xshell-ui";

export function Nothing(props: { title: string; text: string; children?: JSX.Element }) {
  return (
    <View class="flex-1 items-center justify-center gap-4 p-6">
      <View class="max-w-90 gap-1">
        <Text role="title" headingLevel={2} class="text-center">
          {props.title}
        </Text>
        <Text tone="muted" class="text-center">
          {props.text}
        </Text>
      </View>
      {props.children}
    </View>
  );
}
