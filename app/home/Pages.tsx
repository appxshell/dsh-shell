// What is open in each of the app's places. All of them are there, and stay as they are behind the one that shows.

import { View } from "nsh";
import { NavStack } from "nsh/base";

import { ActivityPage } from "../activity/ActivityPage";
import { BotPage } from "../bots/BotPage";
import { BotsPage } from "../bots/BotsPage";
import { DraftPage } from "../bots/DraftPage";
import { PairPage } from "../computers/PairPage";
import type { Followed } from "../connection/follow";
import { ContentsPage } from "../contents/ContentsPage";
import { ServerPage } from "../contents/ServerPage";
import { SkillPage } from "../contents/SkillPage";
import { DeliverablePage } from "../deliverables/DeliverablePage";
import { DeliverablesPage } from "../deliverables/DeliverablesPage";
import { EntryPage } from "../memory/EntryPage";
import { MemoriesPage } from "../memory/MemoriesPage";
import { MemoryPage } from "../memory/MemoryPage";
import { SchedulePage } from "../schedules/SchedulePage";
import { SettingsPage } from "../settings/SettingsPage";
import { AboutPage } from "../spaces/AboutPage";
import { NewSpacePage } from "../spaces/NewSpacePage";
import { SpacePage } from "../spaces/SpacePage";
import { SpacesPage } from "../spaces/SpacesPage";
import { TaskPage } from "../tasks/TaskPage";
import { TasksPage } from "../tasks/TasksPage";
import type { Computer } from "./computer";
import { pages, type Place, place, stacks } from "./places";
import { hasSidebar } from "./room";

type PagesProps = {
  computer: Computer;
  followed: Followed;
  isNew: (spaceId: string) => boolean;
  /** Shows what the space has to show for itself. */
  onAbout: (spaceId: string) => void;
};

export function Pages(props: PagesProps) {
  return (
    <Each of={Object.keys(stacks) as Place[]}>
      {(one) => (
        <View class="min-h-0 flex-1" style={{ display: one() === place() ? "flex" : "none" }}>
          <Stack {...props} of={one()} />
        </View>
      )}
    </Each>
  );
}

function Stack(props: PagesProps & { of: Place }) {
  const { followed } = props;
  // A sidebar has the list of the spaces, so there is no way back to it from a space.
  const first = () => (props.of === "spaces" && hasSidebar() ? 1 : 0);
  return (
    <NavStack state={stacks[props.of]} class="flex-1">
      {(page, index) => {
        const back = () => (index() > first() ? pages.pop : undefined);
        switch (page.name) {
          case "space":
            return (
              <SpacePage followed={followed} id={page.id} onBack={back()} onAbout={() => props.onAbout(page.id)} />
            );
          case "about":
            return <AboutPage followed={followed} id={page.id} onBack={back()} />;
          case "activity":
            return <ActivityPage followed={followed} id={page.id} onBack={pages.pop} />;
          case "contents":
            return <ContentsPage followed={followed} id={page.id} onBack={pages.pop} />;
          case "server":
            return <ServerPage followed={followed} id={page.id} onBack={pages.pop} />;
          case "skill":
            return <SkillPage followed={followed} id={page.id} skill={page.skill} onBack={pages.pop} />;
          case "schedule":
            return <SchedulePage followed={followed} id={page.id} spaceId={page.spaceId} onBack={pages.pop} />;
          case "memories":
            return <MemoriesPage followed={followed} onBack={pages.pop} />;
          case "memory":
            return <MemoryPage followed={followed} card={page.card} onBack={pages.pop} />;
          case "memory-entry":
            return <EntryPage followed={followed} card={page.card} entry={page.entry} onBack={pages.pop} />;
          case "bots":
            return <BotsPage followed={followed} onBack={pages.pop} />;
          case "bot":
            return <BotPage followed={followed} id={page.id} onBack={pages.pop} />;
          case "bot-draft":
            return <DraftPage followed={followed} draft={page.draft} onBack={pages.pop} />;
          case "tasks":
            return <TasksPage followed={followed} />;
          case "task":
            return <TaskPage followed={followed} id={page.id} onBack={pages.pop} />;
          case "spaces":
            return <SpacesPage followed={followed} isNew={props.isNew} />;
          case "deliverables":
            return <DeliverablesPage followed={followed} />;
          case "deliverable":
            return <DeliverablePage followed={followed} url={page.url} onBack={pages.pop} />;
          case "settings":
            return <SettingsPage host={props.computer.host} onBack={pages.pop} />;
          case "new-space":
            return <NewSpacePage followed={followed} onBack={pages.pop} />;
          case "pair":
            return <PairPage onBack={pages.pop} />;
        }
      }}
    </NavStack>
  );
}
