import { type Space, SpaceSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";

import type { BotId } from "../roster/bots.ts";

/**
 * The id of the person's default Space, which the SuperAgent leads: the same in every dsh, and for every session the
 * Space goes on in.
 */
export const DEFAULT_SPACE = "default";

/** The preset of the default Space's sessions. */
export const SUPERAGENT_PRESET = "dsh-shell-superagent";

/** A kind of Space for one ongoing matter, where one Bot leads the others. Every Space but the default one is of such. */
export interface BotLedSpace {
  /** The preset of its root session, which its lead runs on. */
  preset: string;
  name: string;
  about: string;
  lead: BotId;
  /** Whom the lead can hand work to. At least one. */
  members: readonly [BotId, ...BotId[]];
}

/**
 * The first such kind, and so far the only one: every root session on its preset is a Space of its own. Spaces that the
 * person names and staffs come with the protocol's `CreateSpace`.
 */
export const SPACE: BotLedSpace = {
  preset: "dsh-shell-space",
  name: "Space",
  about: "For one ongoing matter: the General Bot leads the Researcher and the Writer",
  lead: "general",
  members: ["researcher", "writer"],
};

export function defaultSpace(): Space {
  return create(SpaceSchema, { id: DEFAULT_SPACE });
}

export function botLedSpace(id: string, title: string): Space {
  return create(SpaceSchema, { id, title, leadBotId: SPACE.lead, memberBotIds: [...SPACE.members] });
}
