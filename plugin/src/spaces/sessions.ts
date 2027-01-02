// Which Space a session of dsh belongs to, and which session the default Space goes on in.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { Context } from "@deepseek-ai/cordis";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { Session, SessionId } from "@deepseek-ai/dsh-session";
import type { Workspace, WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { type BotId, botOn } from "../roster/bots.ts";
import { OWN_FOLDERS } from "./folders.ts";
import { DEFAULT_SPACE, SUPERAGENT_PRESET } from "./index.ts";

/** The folder that the default Space's agents work in, inside dsh's. */
const FOLDER = join(OWN_FOLDERS, "default");
/** What dsh's own interface shows it as, among its projects. */
const TITLE = "DSH Shell";

/** The Space whose lead runs this session, and the lead when it is a Bot. None for any other session. */
export function spaceOf(presets: AgentPresetRegistry, session: Session): { id: string; lead?: BotId } | undefined {
  if (session.header.origin === "subagent") return undefined;
  const preset = presets.presetForSession(session);
  if (preset === SUPERAGENT_PRESET) return { id: DEFAULT_SPACE };
  const lead = botOn(preset);
  return lead === undefined ? undefined : { id: session.id, lead };
}

/** The services of dsh that `defaultSession` uses. */
export const inject = ["agentPresets", "profileContext", "sessionController", "workspaceRegistry"];

let last: Promise<unknown> = Promise.resolve();

/** The session that the default Space goes on in, made now when there is none. */
export function defaultSession(ctx: Context): Promise<SessionId> {
  // One after another, so that two who ask at once don't make two.
  const session = last.then(() => findOrMake(ctx));
  last = session.catch(() => undefined);
  return session;
}

async function findOrMake(ctx: Context): Promise<SessionId> {
  const workspace = await folderOf(ctx);
  const latest = latestIn(ctx, workspace);
  if (latest !== undefined) return latest;
  const sessions: SessionController = ctx.sessionController;
  const { sessionId } = await sessions.create({ workspaceId: workspace.id, agentPreset: SUPERAGENT_PRESET });
  return sessionId;
}

/** The same session, when there is one. Before dsh has started, none can be made. */
export async function findDefault(ctx: Context): Promise<SessionId | undefined> {
  return latestIn(ctx, await folderOf(ctx));
}

/** What dsh has of the folder of the default Space. */
async function folderOf(ctx: Context): Promise<Workspace> {
  const { home }: ProfileContext = ctx.profileContext;
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  const folder = join(home, FOLDER);
  await mkdir(folder, { recursive: true });
  // The one that starts in this folder, when there is one already.
  return workspaces.create(folder, TITLE);
}

function latestIn(ctx: Context, workspace: Workspace): SessionId | undefined {
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  // The latest is in front. In dsh's own interface the person can put others into the folder, talk beside one, and archive
  // or delete one, in which no agent works any more.
  return workspace
    .getSessionHeaders()
    .find(
      ({ id, agentPreset, origin }) =>
        agentPreset === SUPERAGENT_PRESET && origin !== "side" && !workspaces.archivedSessionIds.includes(id),
    )?.id;
}
