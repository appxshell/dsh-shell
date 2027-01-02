// The pages of the app, one over the other.

import { createNavStack } from "nsh/base";

import type { Followed } from "../connection/follow";

export type Page =
  | { name: "home" }
  /** `draft` is what the person is about to say when it opens. */
  | { name: "space"; followed: Followed; id: string; draft?: string }
  | { name: "deliverables"; followed: Followed }
  /** `url` is the address of the version that it opens with. */
  | { name: "deliverable"; followed: Followed; url: string };

const HOME: Page = { name: "home" };

export const pages = createNavStack<Page>([HOME]);

/** Opens a space with something to go on writing, and nothing but the first page to go back to. */
export function speakIn(followed: Followed, id: string, draft: string) {
  pages.setRoutes([HOME, { name: "space", followed, id, draft }]);
}
