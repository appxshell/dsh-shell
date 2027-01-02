// Upstream's tools for schedules, for who leads a Space. They reach every schedule of dsh's and every conversation, so here
// they are kept to the Space that they are used in, and what there is in it is told beforehand. It is part of the plugin
// for leading, which is a file of its own, so it reaches the schedules through a service.

import type { Context } from "@deepseek-ai/cordis";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import type { ToolsService } from "@deepseek-ai/dsh-tools";

import type { Schedules } from "./index.ts";

/** The name of the service that `Schedules` is. */
export const SERVICE = "dshShellSchedules";

declare module "@deepseek-ai/cordis" {
  interface Context {
    [SERVICE]: Schedules;
  }
}

/** What upstream's plugin brings that only leads have. */
export const FOR_LEADS = ["schedule_create", "schedule_edit"];
/** And what nobody has: it would tell of other Spaces. */
export const FOR_NOBODY = ["schedule_list", "schedule_view"];

export function tieSchedules(ctx: Context): void {
  ctx.inject([SERVICE, "systemPrompt", "tools"], (inner) => {
    const schedules = inner[SERVICE];
    const prompt: SystemPrompt = inner.systemPrompt;
    const tools: ToolsService = inner.tools;
    tools.guard(({ name, agent, arguments: given }) =>
      agent !== undefined && FOR_LEADS.includes(name) ? whyNot(schedules, agent.session, given) : undefined,
    );
    prompt.context({
      name: "dsh-shell:schedules",
      order: 0,
      required: true,
      interpolate: false,
      text: ({ agent }) => (agent === undefined ? "" : schedules.toldTo(agent.session)),
    });
  });
}

/** Why a lead can't do that, if so. Another conversation would be one that the person doesn't see in the app. */
function whyNot(schedules: Schedules, session: Session, given: unknown): string | undefined {
  const { id, target } = given as { id?: string; target?: string };
  if (target !== undefined && target !== "this_session") return 'Only "this_session" can be the `target` here';
  if (id !== undefined && !schedules.isOf(session, id)) return "This Space has no schedule with that `id`";
  return undefined;
}
