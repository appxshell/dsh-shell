// Where the person is: in one of the app's places. Each has pages of its own, one over the other, which stay as they are
// while another place shows. The same places are behind the sidebar of a wide window and the tabs of a narrow one.

import type { BotDraft, Memory_Entry, Skill } from "@appxshell/dsh-protocol/dsh";
import { signal } from "nsh";
import { createNavStack } from "nsh/base";

import { addToDraft } from "../spaces/drafts";
import { DEFAULT_SPACE } from "../spaces/SpaceList";

/** `spaces` has all but the default one, which is `chat`. */
export type Place = "chat" | "tasks" | "spaces" | "deliverables";

export type Page =
  | { name: "space"; id: string }
  /** What a space has to show for itself, where there is no room for it beside the conversation. */
  | { name: "about"; id: string }
  /** What the lead of a space did, step by step. */
  | { name: "activity"; id: string }
  /** What the person has put into a space, and over it what they add or change. */
  | { name: "contents"; id: string }
  | { name: "server"; id: string }
  | { name: "skill"; id: string; skill?: Skill }
  /** What is remembered: everywhere, by one agent or in one space, and over it what the person adds or corrects. */
  | { name: "memories" }
  | { name: "memory"; card: string }
  | { name: "memory-entry"; card: string; entry?: Memory_Entry }
  /**
   * What is done at a set time: one that is there, by its id, or a new one, in this space unless the person picks
   * another.
   */
  | { name: "schedule"; id?: string; spaceId?: string }
  /** All the Bots, one of them, and over it what the person changes or saves. */
  | { name: "bots" }
  | { name: "bot"; id: string }
  | { name: "bot-draft"; draft: BotDraft }
  | { name: "tasks" }
  | { name: "task"; id: string }
  | { name: "spaces" }
  | { name: "deliverables" }
  /** `url` is the address of the version that it opens with. */
  | { name: "deliverable"; url: string }
  /** These lie over whatever place the person was in. */
  | { name: "settings" }
  | { name: "pair" }
  | { name: "new-space" };

const stackOf = (page: Page) => createNavStack<Page>([page]);

export const stacks = {
  chat: stackOf({ name: "space", id: DEFAULT_SPACE }),
  tasks: stackOf({ name: "tasks" }),
  spaces: stackOf({ name: "spaces" }),
  deliverables: stackOf({ name: "deliverables" }),
} as const satisfies Record<Place, unknown>;

const shown = signal<Place>("chat");

/** Tracked where it is read, like the functions below that tell where the person is. */
export const place = (): Place => shown();
const routes = () => stacks[place()].routes();
export const topPage = (): Page | undefined => routes().at(-1);
/** How many pages lie over the first of the place. */
export const depth = () => routes().length - 1;
/** The space that the person is in, also while one of its pages lies over it. */
export function openedSpace(): string | undefined {
  const space = routes().findLast(({ name }) => name === "space");
  return space?.name === "space" && !routes().some(isOver) ? space.id : undefined;
}
/** Which of the pages that lie over every place the person is in. */
export const isIn = (page: "settings" | "bots") => routes().find(isOver)?.name === page;
/** Whether it lies over a place without belonging to it, with all that is over it. */
const isOver = ({ name }: Page) => name === "settings" || name === "new-space" || name === "bots";

export const pages = {
  push: (page: Page) => stacks[place()].push(page),
  pop: () => stacks[place()].pop(),
};

/** Shows a place as the person left it, or its first page when they are in it already. */
export function go(to: Place) {
  const wasThere = to === place() && !routes().some(isOver);
  backToPlace();
  if (wasThere) stacks[to].popToRoot();
  shown.set(to);
}

export function openSpace(id: string) {
  if (id === DEFAULT_SPACE) {
    go("chat");
    return;
  }
  backToPlace();
  const [list, open] = stacks.spaces.routes();
  const isOpen = open?.name === "space" && open.id === id;
  stacks.spaces.setRoutes([list ?? { name: "spaces" }, isOpen ? open : { name: "space", id }]);
  shown.set("spaces");
}

/** Opens a space with the beginning of something to say in it. */
export function speakIn(id: string, beginning: string) {
  addToDraft(id, beginning);
  openSpace(id);
}

export const openSettings = () => lay({ name: "settings" });
export const openBots = () => lay({ name: "bots" });
export const openNewSpace = () => lay({ name: "new-space" });

function lay(page: Page) {
  if (topPage()?.name === page.name) return;
  backToPlace();
  pages.push(page);
}

/** What lies over a place doesn't stay there when the person goes elsewhere. */
function backToPlace() {
  const at = routes().findIndex(isOver);
  if (at >= 0) stacks[place()].setRoutes(routes().slice(0, at));
}

/** Everything is another computer's from now on. */
export function startOver() {
  backToPlace();
  for (const stack of Object.values(stacks)) stack.popToRoot();
  shown.set("chat");
}
