// What a space has to show for itself, where there is no room for it beside the conversation.

import { View } from "nsh";
import { t } from "nsh/i18n";

import type { Followed } from "../connection/follow";
import { Page } from "../home/Page";
import { COLUMN } from "../home/room";
import { nameIn } from "./SpaceList";
import { SpaceOverview } from "./SpaceOverview";

export function AboutPage(props: { followed: Followed; id: string; onBack?: () => void }) {
  return (
    <Page
      testID="about-space"
      title={t("about_space.of", { space: nameIn(props.followed, props.id) })}
      onBack={props.onBack}
    >
      <View class={COLUMN + " flex-1"}>
        <SpaceOverview followed={props.followed} id={props.id} />
      </View>
    </Page>
  );
}
