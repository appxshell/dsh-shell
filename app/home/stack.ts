// The pages of the app, one over the other.

import { createNavStack } from "nsh/base";

import type { Followed } from "../connection/follow";

export type Page = { name: "home" } | { name: "space"; followed: Followed; id: string };

export const pages = createNavStack<Page>([{ name: "home" }]);
