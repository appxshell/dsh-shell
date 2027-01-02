// What an agent of ours is told of the place it works in, and that it looks at nothing else on the computer unless the
// person allows it. Where it may write, dsh sees to, which lets every agent read whatever the person can.

import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { Session } from "@deepseek-ai/dsh-session";
import type { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import type { WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { botOn } from "../roster/bots.ts";
import { inject as KNOWS_FOLDERS, isInReach, pathsOf, workspaceOf } from "./folders.ts";

/** The services of dsh that `settleIn` uses. */
export const inject = ["agentPresets", "workingDirectory", ...KNOWS_FOLDERS];

/** Upstream's tools that look at files, and what each calls the place to look in. */
const LOOKS: Record<string, string> = { read: "file_path", glob: "path", grep: "path" };

/** What a member hears in place of the person's answer. dsh lets only leads ask. */
const NOT_A_MEMBER =
  "That is outside the folders of this Space, and only the Bot that leads it can ask the person for leave. Say in your result what you would have needed.";

export function settleIn(ctx: Context): void {
  const presets: AgentPresetRegistry = ctx.agentPresets;

  ctx.on("agent/created", ({ agent }: { agent: Agent }) => {
    const { session } = agent;
    const prompt: SystemPrompt = agent.ctx.systemPrompt;
    // Required, or it is dropped with everything that isn't our own instructions. Read anew before each turn.
    const text = () => foldersTold(pathsOf(ctx, session));
    prompt.context({ name: "dsh-shell:folders", order: 0, required: true, interpolate: false, text });
  });

  // dsh never moves a session out of the folder it has begun in, and lets it write there also after the person has taken
  // that from the Space.
  ctx.on("agent/pre-step", async ({ agent, step }, next) => {
    const workspace = workspaceOf(ctx, agent.session);
    if (step === 1 && workspace !== undefined && botOn(presets.presetForSession(agent.session)) !== undefined) {
      const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
      const main = workspaces.environments.mainDirectory(workspace.defaultEnvironmentId);
      if (ctx.workingDirectory.get(agent.session) !== main) await ctx.workingDirectory.set(agent, main);
    }
    return next();
  });

  ctx.on("tools/pre-execute", async (call, next) => {
    const decision = await next();
    const { agent, name } = call;
    const field = LOOKS[name];
    if (decision.kind !== "allow" || agent === undefined || field === undefined) return decision;
    const { session } = agent;
    const place = (call.arguments as Record<string, unknown>)[field];
    if (botOn(presets.presetForSession(session)) === undefined) return decision;
    const startsIn: string = ctx.workingDirectory.get(session);
    if (typeof place !== "string" || isInReach(ctx, session, startsIn, place)) return decision;
    return isMember(session) ? { kind: "deny", reason: NOT_A_MEMBER } : { kind: "ask", reason: "" };
  });
}

const isMember = ({ header }: Session) => header.origin === "subagent";

function foldersTold(paths: string[]): string {
  if (paths.length === 0) return "";
  const [main, ...others] = paths.map((path) => `- ${JSON.stringify(path)}`);
  const list = [`${main}, where you start`, ...others].join("\n");
  return `The person's own folders that you work in:\n${list}\nFind things in them with \`glob\` and \`grep\`. What is there is theirs: change or delete nothing that the work doesn't ask for.`;
}
