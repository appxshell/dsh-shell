// The header of a page that lies over the first one, where the system has none of its own.

import { type JSX, View } from "nsh";
import { t } from "nsh/i18n";
import { Icon, IconButton, Panel, Text } from "xshell-ui";

export function PageHeader(props: { title: string; onBack: () => void; trailing?: JSX.Element }) {
  return (
    <Panel edge="top">
      <View class="min-h-12 flex-row items-center gap-2 px-3">
        <IconButton
          variant="ghost"
          accessibilityLabel={t("back")}
          icon={<Icon name="chevron-left" size={16} />}
          onPress={props.onBack}
        />
        <Text role="headline" headingLevel={1} class="flex-1" numberOfLines={1}>
          {props.title}
        </Text>
        {props.trailing}
      </View>
    </Panel>
  );
}
