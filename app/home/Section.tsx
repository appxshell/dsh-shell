// A part of a page that is about one thing: what it is called, what it is for, and what there is to do.

import { type JSX, View } from "nsh";
import { Text } from "xshell-ui";

export function Section(props: { title: string; about?: string; children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-3">
      <View class="gap-1">
        <Text role="title" headingLevel={2}>
          {props.title}
        </Text>
        <If when={props.about}>{(about) => <Text tone="muted">{about()}</Text>}</If>
      </View>
      {props.children}
    </View>
  );
}
