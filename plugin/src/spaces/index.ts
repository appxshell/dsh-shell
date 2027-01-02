import { type Folder, type Space, SpaceSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

import type { BotId } from "../roster/bots.ts";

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

/** The same Space, as long as the person hasn't put it away. */
export function inUse(space: Space): Space {
  if (space.archived) throw new RemoteError("UnsupportedOperationError", "The Space is put away", {});
  return space;
}

/**
 * A Space for one ongoing matter: every session that runs a Bot and that no lead has started is one, whether the person
 * made it here or in dsh's own interface.
 */
export function botLedSpace(id: string, lead: BotId, title: string, folders: Folder[]): Space {
  return create(SpaceSchema, { id, title, leadBotId: lead, folders });
}
