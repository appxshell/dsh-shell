import type { BotId } from "../roster/bots.ts";

/** A group room around one ongoing matter, where one Bot leads the others. */
export interface Space {
  /** The preset of its root session, which its lead runs on. */
  preset: string;
  name: string;
  about: string;
  lead: BotId;
  /** Whom the lead can hand work to. At least one. */
  members: readonly [BotId, ...BotId[]];
}

/**
 * The first kind of space, and so far the only one: every root session on its preset is a space of its own. Spaces that
 * the person names and staffs come with the protocol's `CreateSpace`.
 */
export const SPACE: Space = {
  preset: "dsh-shell-space",
  name: "Space",
  about: "A room for one ongoing matter: the General Bot leads the Researcher and the Writer",
  lead: "general",
  members: ["researcher", "writer"],
};
