// Every space but the default one, where there is no sidebar that has them.

import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import { Button, Collapsible, Icon, IconButton, Skeleton } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Nothing } from "../home/Nothing";
import { Page } from "../home/Page";
import { openNewSpace, openSpace } from "../home/places";
import { COLUMN } from "../home/room";
import { waitingIn } from "../tasks/TaskList";
import { SpaceList, spacesInUse, spacesPutAway } from "./SpaceList";

export function SpacesPage(props: { followed: Followed; isNew: (spaceId: string) => boolean }) {
  const spaces = () => spacesInUse(props.followed);
  const putAway = () => spacesPutAway(props.followed);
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
            when={there().length + putAway().length > 0}
            else={
              <Nothing title={t("spaces.none")} text={t("spaces.none_means")}>
                <Button variant="primary" label={t("new.title")} disabled={away()} onPress={openNewSpace} />
              </Nothing>
            }
          >
            <Scroll class="flex-1">
              <View class={COLUMN + " gap-4 p-4"}>
                <If when={there().length > 0}>
                  <SpaceList
                    spaces={there()}
                    isNew={props.isNew}
                    waits={(id) => waitingIn(props.followed.tasks(), id) > 0}
                    onOpen={({ id }) => openSpace(id)}
                  />
                </If>
                <If when={putAway().length > 0}>
                  <Collapsible testID="put-away" title={t("spaces.put_away", { count: String(putAway().length) })}>
                    <SpaceList
                      spaces={putAway()}
                      isNew={() => false}
                      waits={() => false}
                      onOpen={({ id }) => openSpace(id)}
                    />
                  </Collapsible>
                </If>
              </View>
            </Scroll>
          </If>
        )}
      </If>
    </Page>
  );
}
