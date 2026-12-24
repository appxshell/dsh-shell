import { DSH_VERSION } from "@appxshell/dsh-protocol";
import type { Context } from "@deepseek-ai/cordis";

import { version } from "../package.json";
import * as SignIn from "./sign-in/index.ts";

/** Our plugin's name in dsh's diagnostics. */
export const name = "dsh-shell";

/** Called by dsh when it loads the plugin. */
export function apply(ctx: Context): void {
  ctx.logger.info(`DSH Shell plugin ${version} loaded (DSH protocol ${DSH_VERSION})`);
  // A plugin of its own, because it waits for services that not every dsh has. Nothing here waits for it.
  void ctx.plugin(SignIn);
}
