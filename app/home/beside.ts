// What lies in the panel beside a conversation: a task, or what was done in the space.

import { signal } from "nsh";

import { type Page, pages, topPage } from "./places";
import { hasPanel } from "./room";

/** What can lie in the panel beside the space that is open, where there is room for it. */
export type Beside = Extract<Page, { name: "task" | "activity" }>;
const beside = signal<{ space: string; page: Beside } | undefined>(undefined);

/** Shows it without taking the conversation away, if there is room, and otherwise over where the person is. */
export function openBeside(page: Beside) {
  const top = topPage();
  if (top?.name === "space" && hasPanel()) beside.set({ space: top.id, page });
  else pages.push(page);
}

export const closeBeside = () => beside.set(undefined);

/** What was opened beside this space. */
export const besideSpace = (id: string): Beside | undefined => (beside()?.space === id ? beside()?.page : undefined);
