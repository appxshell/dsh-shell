// What the window shows: what there is to pick from, and over it the space that the person has opened.

import type { JSX } from "nsh";
import { NavPage, NavStack } from "nsh/base";

import { SpacePage } from "../spaces/SpacePage";
import { pages } from "./stack";

export function Pages(props: { home: () => JSX.Element }) {
  return (
    <NavStack state={pages} class="flex-1">
      {(page) =>
        page.name === "space" ? (
          <SpacePage followed={page.followed} id={page.id} onBack={() => pages.pop()} />
        ) : (
          <NavPage headerVisible={false}>{props.home()}</NavPage>
        )
      }
    </NavStack>
  );
}
