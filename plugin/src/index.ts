import { DSH_VERSION } from "@appxshell/dsh-protocol";
import type { Context } from "@deepseek-ai/cordis";

import { version } from "../package.json";
import * as Roster from "./roster/index.ts";
import * as SignIn from "./sign-in/index.ts";

/** Our plugin's name in dsh's diagnostics. */
export const name = "dsh-shell";

/** Called by dsh when it loads the plugin. */
export function apply(ctx: Context): void {
  ctx.logger.info(`DSH Shell plugin ${version} loaded (DSH protocol ${DSH_VERSION})`);
  // Plugins of their own, because they wait for services that not every dsh has. Nothing here waits for them.
  void ctx.plugin(Roster);
  void ctx.plugin(SignIn);
}
