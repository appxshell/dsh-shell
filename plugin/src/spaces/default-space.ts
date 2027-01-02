// The default Space is there from the start: once dsh has started, its session is made unless there is one.

import type { Context } from "@deepseek-ai/cordis";
import type { AppReady } from "@deepseek-ai/dsh-cmdline";

import { defaultSession, inject as MAKES } from "./sessions.ts";

export const name = "dsh-shell:default-space";
export const inject = [...MAKES, "appReady"];

export function apply(ctx: Context): void {
  const ready: AppReady | undefined = ctx.appReady;
  ctx.effect(() => {
    // Before that, the SuperAgent's preset may not be there yet.
    const cancel = ready?.onReady(() => {
      defaultSession(ctx).catch((error: unknown) => ctx.logger.error("The default Space can't be made", error));
    });
    return () => cancel?.();
  }, "dsh-shell: default Space");
}
