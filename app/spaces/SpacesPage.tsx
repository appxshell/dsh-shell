// Every space but the default one, where there is no sidebar that has them.

import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Icon, IconButton, Skeleton } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Nothing } from "../home/Nothing";
import { Page } from "../home/Page";
import { openNewSpace, openSpace } from "../home/places";
import { COLUMN } from "../home/room";
import { waitingIn } from "../tasks/TaskList";
import { DEFAULT_SPACE, SpaceList } from "./SpaceList";

export function SpacesPage(props: { followed: Followed; isNew: (spaceId: string) => boolean }) {
  const spaces = () => props.followed.spaces()?.filter(({ id }) => id !== DEFAULT_SPACE);
  const away = () => props.followed.trouble() !== undefined;
  return (
    <Page
      testID="spaces"
      title={t("spaces.title")}
      trailing={
        <IconButton
          variant="ghost"
          accessibilityLabel={t("new.title")}
          icon={<Icon name="plus" />}
          disabled={away()}
          onPress={openNewSpace}
        />
      }
    >
      <If when={spaces()} else={<Skeleton lines={3} class="m-4" />}>
        {(there) => (
          <If
            when={there().length > 0}
            else={
              <Nothing title={t("spaces.none")} text={t("spaces.none_means")}>
                <Button variant="primary" label={t("new.title")} disabled={away()} onPress={openNewSpace} />
              </Nothing>
            }
          >
            <Scroll class="flex-1">
              <View class={COLUMN + " p-4"}>
                <SpaceList
                  spaces={there()}
                  isNew={props.isNew}
                  waits={(id) => waitingIn(props.followed.tasks(), id) > 0}
                  onOpen={({ id }) => openSpace(id)}
                />
              </View>
            </Scroll>
          </If>
        )}
      </If>
    </Page>
  );
}
