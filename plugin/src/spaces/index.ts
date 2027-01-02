import { type Space, SpaceSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";

import { type BotId, othersThan } from "../roster/bots.ts";

/**
 * The id of the person's default Space, which the SuperAgent leads: the same in every dsh, and for every session the
 * Space goes on in.
 */
export const DEFAULT_SPACE = "default";

/** The preset of the default Space's sessions. */
export const SUPERAGENT_PRESET = "dsh-shell-superagent";

export function defaultSpace(): Space {
  return create(SpaceSchema, { id: DEFAULT_SPACE });
}

/**
 * A Space for one ongoing matter: every session that runs a Bot and that no lead has started is one. Spaces that the
 * person names and staffs come with the protocol's `CreateSpace`.
 */
export function botLedSpace(id: string, lead: BotId, title: string): Space {
  return create(SpaceSchema, { id, title, leadBotId: lead, memberBotIds: othersThan(lead) });
}
