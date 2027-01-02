// One line that says what stands between the person and the computer that the app shows, over every page. Nothing when
// nothing does.

import { context, View } from "nsh";
import { Button, Spinner, Text } from "xshell-ui";

import { COLUMN } from "./room";

export interface Line {
  text: string;
  /** Otherwise it only takes a moment. */
  wrong: boolean;
  /** What the person can do about it. */
  act?: { label: string; onPress: () => void };
}

/** What there is to say now. Tracked where it is read. */
export const LineContext = context<() => Line | undefined>(() => undefined);

export function HostLine() {
  const line = LineContext();
  return (
    <View accessibilityLiveRegion="polite">
      <If when={line()}>
        {(now) => (
          <View testID="host-line" class="bg-foreground/5 px-4 py-2">
            <View class={COLUMN + " min-h-(--control-sm) flex-row items-center gap-2"}>
              <If when={now().wrong} else={<Spinner size={12} tone="muted" />}>
                <View class="bg-warning size-2 rounded-full" />
              </If>
              <Text role="detail" class="min-w-0 flex-1">
                {now().text}
              </Text>
              <If when={now().act}>{(act) => <Button label={act().label} onPress={() => act().onPress()} />}</If>
            </View>
          </View>
        )}
      </If>
    </View>
  );
}
