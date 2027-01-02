// Makes a Space for one matter of the person's, with the lead, the members and the folders that they picked.

import { randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";

import type { CreateSpaceRequest, FolderChoice, Space } from "@appxshell/dsh-protocol/dsh";
import type { Context } from "@deepseek-ai/cordis";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import type { Workspace, WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import { inject as BRINGS_IN, type Members } from "../members/index.ts";
import type { Records } from "../records/index.ts";
import { botIn, BOTS, presetOf } from "../roster/bots.ts";
import type { Timeline } from "../timeline/index.ts";
import { allowed, foldersOf, inject as KNOWS_FOLDERS, OWN_FOLDERS, pathOf } from "./folders.ts";
import { botLedSpace } from "./index.ts";

/** The services of dsh that `createSpace` uses. */
export const inject = [...KNOWS_FOLDERS, ...BRINGS_IN, "sessionController"];

const LONGEST_TITLE = 80;
const MOST_FOLDERS = 20;

interface Parts {
  records: Records;
  timeline: Timeline;
  members: Members;
}

/** Comes back once its lead has heard what it is for. */
export async function createSpace(ctx: Context, parts: Parts, request: CreateSpaceRequest): Promise<Space> {
  const { records, timeline, members } = parts;
  const sessions: SessionController = ctx.sessionController;
  const title = request.title.trim();
  const purpose = request.purpose.trim();
  if (title === "" || title.length > LONGEST_TITLE) {
    throw invalid(`A Space has a name of ${LONGEST_TITLE} characters at most`);
  }
  if (purpose === "") throw invalid("A Space is for something");
  const lead = botIn(request.leadBotId || "general");
  const others = [...new Set(request.memberBotIds.map(botIn))].filter((id) => id !== lead);
  const folders = await foldersIn(ctx, request.folders);

  const workspace = await workspaceFor(ctx, title, folders);
  const { sessionId } = await sessions.create({ workspaceId: workspace.id, agentPreset: presetOf(lead) });
  const found = await sessions.resolveAgent(sessionId);
  if ("error" in found) throw new Error("The new Space can't be reached", { cause: found.error });
  records.saveSpace(botLedSpace(sessionId, lead, title, foldersOf(ctx, found.agent.session)));
  // For dsh's own interface, and so that dsh doesn't think of another.
  await sessions.rename({ sessionId, title });
  for (const member of others) {
    // eslint-disable-next-line no-await-in-loop -- in the order that the person picked them
    await members.join(found.agent, member).catch((error: unknown) =>
      // The Space does without, and shows who is there. Its lead can still bring that Bot in.
      ctx.logger.error(`${BOTS[member].name} can't be put into the new Space`, error),
    );
  }
  const space = records.space(sessionId);
  if (space === undefined) throw new Error("The new Space is gone");
  await timeline.say(space, randomUUID(), purpose);
  return space;
}

async function foldersIn(ctx: Context, choices: FolderChoice[]): Promise<string[]> {
  if (choices.length > MOST_FOLDERS) throw invalid(`A Space can have ${MOST_FOLDERS} folders at most`);
  const paths = await Promise.all(
    choices.map(({ folder }) => {
      if (folder.case === "path") return allowed(ctx, folder.value);
      const path = pathOf(ctx, folder.value ?? "");
      if (path === undefined) throw invalid("No Space works in a folder with that id");
      return allowed(ctx, path);
    }),
  );
  return [...new Set(paths)];
}

/** A workspace of dsh's for this Space alone, whoever else works in these folders. */
async function workspaceFor(ctx: Context, title: string, folders: string[]): Promise<Workspace> {
  const { home }: ProfileContext = ctx.profileContext;
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  const own = join(home, OWN_FOLDERS, randomUUID());
  await mkdir(own, { recursive: true });
  // Of a folder that has a workspace already, dsh gives that one.
  const workspace = await workspaces.create(own, title);
  if (folders.length > 0) {
    const resources = folders.map((path) => ({ kind: "dir", path }) as const);
    await workspaces.environments.setResources(workspace.defaultEnvironmentId, resources);
    await rmdir(own);
  }
  return workspace;
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
