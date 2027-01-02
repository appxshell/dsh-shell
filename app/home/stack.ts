// The pages of the app, one over the other.

import type { Skill } from "@appxshell/dsh-protocol/dsh";
import { createNavStack } from "nsh/base";

import type { Followed } from "../connection/follow";

export type Page =
  | { name: "home" }
  | { name: "new-space"; followed: Followed }
  /** `draft` is what the person is about to say when it opens. */
  | { name: "space"; followed: Followed; id: string; draft?: string }
  /** What is in a space, and over it what the person adds or changes. */
  | { name: "contents"; followed: Followed; id: string }
  | { name: "server"; followed: Followed; id: string }
  | { name: "skill"; followed: Followed; id: string; skill?: Skill }
  | { name: "deliverables"; followed: Followed }
  /** `url` is the address of the version that it opens with. */
  | { name: "deliverable"; followed: Followed; url: string };

const HOME: Page = { name: "home" };

export const pages = createNavStack<Page>([HOME]);

/** Opens a space, with nothing but the first page to go back to. */
export function openSpace(followed: Followed, id: string) {
  pages.setRoutes([HOME, { name: "space", followed, id }]);
}

/** Opens a space with something to go on writing, and nothing but the first page to go back to. */
export function speakIn(followed: Followed, id: string, draft: string) {
  pages.setRoutes([HOME, { name: "space", followed, id, draft }]);
}
