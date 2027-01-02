// What the window shows: what there is to pick from, and over it what the person has opened.

import type { JSX } from "nsh";
import { NavPage, NavStack } from "nsh/base";

import { ContentsPage } from "../contents/ContentsPage";
import { ServerPage } from "../contents/ServerPage";
import { SkillPage } from "../contents/SkillPage";
import { DeliverablePage } from "../deliverables/DeliverablePage";
import { DeliverablesPage } from "../deliverables/DeliverablesPage";
import { NewSpacePage } from "../spaces/NewSpacePage";
import { SpacePage } from "../spaces/SpacePage";
import { pages } from "./stack";

export function Pages(props: { home: () => JSX.Element }) {
  const back = () => pages.pop();
  return (
    <NavStack state={pages} class="flex-1">
      {(page) => {
        switch (page.name) {
          case "home":
            return <NavPage headerVisible={false}>{props.home()}</NavPage>;
          case "new-space":
            return <NewSpacePage followed={page.followed} onBack={back} />;
          case "space":
            return <SpacePage followed={page.followed} id={page.id} draft={page.draft} onBack={back} />;
          case "contents":
            return <ContentsPage followed={page.followed} id={page.id} onBack={back} />;
          case "server":
            return <ServerPage followed={page.followed} id={page.id} onBack={back} />;
          case "skill":
            return <SkillPage followed={page.followed} id={page.id} skill={page.skill} onBack={back} />;
          case "deliverables":
            return <DeliverablesPage followed={page.followed} onBack={back} />;
          case "deliverable":
            return <DeliverablePage followed={page.followed} url={page.url} onBack={back} />;
        }
      }}
    </NavStack>
  );
}
