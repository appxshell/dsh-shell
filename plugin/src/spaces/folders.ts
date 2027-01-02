// The person's own folders that the agents of a Space work in. dsh keeps them, as the folders of the Space's workspace.

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { type Folder, FolderSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { Session, SessionId } from "@deepseek-ai/dsh-session";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import type { Workspace, WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

/** Where the folders are, inside dsh's, that Spaces have for themselves. */
export const OWN_FOLDERS = join("dsh-shell", "spaces");

/** The services of dsh that are used here. */
export const inject = ["profileContext", "workspaceRegistry"];

/** Where the person's folders are that this agent works in, the main one first. */
export function pathsOf(ctx: Context, session: Session): string[] {
  return pathsIn(ctx, workspaceOf(ctx, session));
}

/** The workspace of the Space that an agent works in, if it has one. */
export function workspaceOf(ctx: Context, { id, header }: Session): Workspace | undefined {
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  return workspaces.resolveBySession(header.origin === "subagent" ? (header.parentSession ?? id) : id);
}

/** The person's folders that a Space works in, as the protocol has them. */
export function foldersOf(ctx: Context, spaceId: string): Folder[] {
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  const paths = pathsIn(ctx, workspaces.resolveBySession(spaceId as SessionId));
  return paths.map((path) => create(FolderSchema, { id: idOf(path), title: basename(path) }));
}

/** Whether it is one that a Space has for itself, inside dsh's. */
export function isOwn(ctx: Context, path: string): boolean {
  const { home }: ProfileContext = ctx.profileContext;
  return holds(physical(join(home, OWN_FOLDERS)), path);
}

/** Where the folder is that a Space already works in under this id. */
export function pathOf(ctx: Context, id: string): string | undefined {
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  return workspaces
    .list()
    .flatMap((workspace) => pathsIn(ctx, workspace))
    .find((path) => idOf(path) === id);
}

/**
 * Where a folder that the person picked really is. Throws when it isn't there, or when it holds more than one matter
 * can need: everything of theirs, dsh's own files, or what programs keep for themselves, such as keys.
 */
export async function allowed(ctx: Context, picked: string): Promise<string> {
  const { home }: ProfileContext = ctx.profileContext;
  const path = isAbsolute(picked) ? await realpath(picked).catch(() => undefined) : undefined;
  if (path === undefined || !(await stat(path)).isDirectory()) {
    throw new RemoteError("dshNoFolderError", `There is no folder ${JSON.stringify(picked)}`, {});
  }
  const [persons, dshs] = [physical(homedir()), physical(home)];
  const inHome = holds(persons, path) ? relative(persons, path) : "";
  const isTooMuch = holds(path, persons) || dirname(path) === path || inHome.startsWith(".");
  if (isTooMuch || holds(path, dshs) || holds(dshs, path)) {
    throw new RemoteError("dshFolderNotAllowedError", `No Space works in ${JSON.stringify(path)}`, {});
  }
  return path;
}

/**
 * Whether an agent can look at this place without asking the person: in the folders it works in, and where dsh puts
 * what is too long for an answer.
 */
export function isInReach(ctx: Context, session: Session, startsIn: string, place: string): boolean {
  const { home }: ProfileContext = ctx.profileContext;
  const path = physical(resolve(startsIn, place));
  const reached = [startsIn, ...pathsOf(ctx, session), "/tmp", tmpdir()]
    .map(physical)
    .filter((one) => holds(one, path));
  // dsh's folder has the person's keys. A wider one that holds it, or the one for temporary files, doesn't open it.
  const dshs = physical(home);
  return holds(dshs, path) ? reached.some((one) => one !== dshs && holds(dshs, one)) : reached.length > 0;
}

function pathsIn(ctx: Context, workspace: Workspace | undefined): string[] {
  if (workspace === undefined) return [];
  const workspaces: WorkspaceRegistry = ctx.workspaceRegistry;
  const { resources = [] } = workspaces.environments.get(workspace.defaultEnvironmentId) ?? {};
  return resources.map(({ path }) => path).filter((path) => !isOwn(ctx, path));
}

function idOf(path: string): string {
  return createHash("sha256").update(path).digest("hex").slice(0, 16);
}

/** Whether a folder is this place, or has it somewhere inside. */
function holds(folder: string, place: string): boolean {
  const way = relative(folder, place);
  return way === "" || (way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way));
}

/** Where a path really leads, as far as it does. */
function physical(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    const above = dirname(path);
    return above === path ? path : join(physical(above), basename(path));
  }
}
