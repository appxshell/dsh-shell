import { DSH_VERSION } from "@appxshell/dsh-protocol";
import type { Context } from "@deepseek-ai/cordis";

import { version } from "../package.json";

/** Our plugin's name in dsh's diagnostics. */
export const name = "dsh-shell";

/** Called by dsh when it loads the plugin. So far it only says that it is there, and which DSH protocol it speaks. */
export function apply(ctx: Context): void {
  ctx.logger.info(`DSH Shell plugin ${version} loaded (DSH protocol ${DSH_VERSION})`);
}
