// The default Space is there from the start: when dsh has started and it has no session yet, one is made for it.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { Context } from "@deepseek-ai/cordis";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { AppReady } from "@deepseek-ai/dsh-cmdline";
import type { WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { SUPERAGENT_PRESET } from "./index.ts";

/** The folder that its agents work in, inside dsh's. */
export const FOLDER = join("dsh-shell", "spaces", "default");
/** What dsh's own interface shows it as, among its projects. */
const TITLE = "DSH Shell";

export const name = "dsh-shell:default-space";
export const inject = ["agentPresets", "appReady", "profileContext", "sessionController", "workspaceRegistry"];

export function apply(ctx: Context): void {
  const ready: AppReady | undefined = ctx.appReady;
  ctx.effect(() => {
    // Before that, the SuperAgent's preset may not be there yet.
    const cancel = ready?.onReady(() => {
      ensure(ctx).catch((error: unknown) => ctx.logger.error("The default Space can't be made", error));
    });
    return () => cancel?.();
  }, "dsh-shell: default Space");
}

async function ensure(ctx: Context): Promise<void> {
  const { home }: ProfileContext = ctx.profileContext;
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  const sessions: SessionController = ctx.sessionController;
  const folder = join(home, FOLDER);
  await mkdir(folder, { recursive: true });
  // The one that starts in this folder, when there is one already.
  const workspace = await workspaces.create(folder, TITLE);
  if (workspace.sessionIds.length > 0) return;
  await sessions.create({ workspaceId: workspace.id, agentPreset: SUPERAGENT_PRESET });
}
