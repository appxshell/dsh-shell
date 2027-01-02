import { DSH_VERSION } from "@appxshell/dsh-protocol";
import type { Context } from "@deepseek-ai/cordis";

import { version } from "../package.json";
import * as ProtocolEntry from "./protocol/index.ts";
import * as Roster from "./roster/index.ts";
import * as SignIn from "./sign-in/index.ts";
import * as DefaultSpace from "./spaces/default-space.ts";

/** Our plugin's name in dsh's diagnostics. */
export const name = "dsh-shell";

/** Called by dsh when it loads the plugin. */
export function apply(ctx: Context): void {
  ctx.logger.info(`DSH Shell plugin ${version} loaded (DSH protocol ${DSH_VERSION})`);
  // Plugins of their own, because they wait for services that not every dsh has. Nothing here waits for them.
  for (const part of [Roster, SignIn, DefaultSpace, ProtocolEntry]) {
    // One that waits has settled too. Awaiting it instead would call that a failure.
    void ctx
      .use(part)
      .settle()
      .then((settled) => {
        if ("reason" in settled) ctx.logger.error(`${part.name} can't start`, settled.reason);
      });
  }
}
