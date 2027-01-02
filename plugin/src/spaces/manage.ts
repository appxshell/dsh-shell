// What the person does with a Space itself: makes one for a matter, with the lead, the members and the folders that they
// pick, changes it, and puts it away once the matter is over.

import { randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";

import type {
  AddMemberRequest,
  CreateSpaceRequest,
  FolderChoice,
  RemoveMemberRequest,
  Space,
  UpdateSpaceRequest,
} from "@appxshell/dsh-protocol/dsh";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { SessionController } from "@deepseek-ai/dsh-api-session-controller";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { SessionId } from "@deepseek-ai/dsh-session";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import type { Workspace, WorkspaceRegistry } from "@deepseek-ai/dsh-workspace";

import type { Records } from "../records/index.ts";
import { BOT_IDS, type BotId, BOTS, presetOf } from "../roster/bots.ts";
import type { Schedules } from "../schedules/index.ts";
import type { Timeline } from "../timeline/index.ts";
import { allowed, foldersOf, inject as KNOWS_FOLDERS, isOwn, OWN_FOLDERS, pathOf } from "./folders.ts";
import { botLedSpace, DEFAULT_SPACE, inUse } from "./index.ts";
import type { Members } from "./members.ts";

/** The services of dsh that `Manage` uses. */
export const inject = [...KNOWS_FOLDERS, "sessionController"];

const LONGEST_TITLE = 80;
const MOST_FOLDERS = 20;

interface Parts {
  records: Records;
  timeline: Timeline;
  members: Members;
  schedules: Schedules;
}

export class Manage {
  readonly #ctx: Context;
  readonly #records: Records;
  readonly #timeline: Timeline;
  readonly #members: Members;
  readonly #schedules: Schedules;

  constructor(ctx: Context, { records, timeline, members, schedules }: Parts) {
    this.#ctx = ctx;
    this.#records = records;
    this.#timeline = timeline;
    this.#members = members;
    this.#schedules = schedules;
  }

  /** Comes back once the lead has heard what the Space is for. */
  async create(request: CreateSpaceRequest): Promise<Space> {
    const sessions: SessionController = this.#ctx.sessionController;
    const title = titleOf(request.title);
    const purpose = request.purpose.trim();
    if (purpose === "") throw invalid("A Space is for something");
    const leadBot = botIn(request.leadBotId || "general");
    const bots = [...new Set(request.memberBotIds.map(botIn))].filter((id) => id !== leadBot);
    const folders = await this.#pathsIn(request.folders);

    const workspace = await this.#workspaceFor(title, folders);
    const { sessionId } = await sessions.create({ workspaceId: workspace.id, agentPreset: presetOf(leadBot) });
    const space = botLedSpace(sessionId, leadBot, title, foldersOf(this.#ctx, sessionId));
    this.#records.saveSpace(space);
    // For dsh's own interface, and so that dsh doesn't think of another.
    await sessions.rename({ sessionId, title });
    const lead = await this.#leadOf(space);
    for (const bot of bots) {
      // eslint-disable-next-line no-await-in-loop -- in the order that the person picked them
      await this.#members.add(space, lead, bot).catch((error: unknown) =>
        // The Space does without, and shows who is there. Its lead can still bring that Bot in.
        this.#ctx.logger.error(`${BOTS[bot].name} can't be put into the new Space`, error),
      );
    }
    await this.#timeline.say(space, randomUUID(), purpose);
    return this.#now(sessionId);
  }

  async update({ spaceId, title, folders, archived }: UpdateSpaceRequest): Promise<Space> {
    const space = this.#space(spaceId);
    const workspaces: WorkspaceRegistry = this.#ctx.workspaceRegistry;
    const sessions: SessionController = this.#ctx.sessionController;
    const sessionId = spaceId as SessionId;
    const named = title === undefined ? undefined : titleOf(title);
    // First, as nothing can be changed in one that is away. Our records follow from what dsh then tells.
    if (archived === false) await workspaces.unarchiveSession(sessionId);
    else if (named !== undefined || folders !== undefined) inUse(space);
    if (folders !== undefined) await this.#setFolders(space, folders.folders);
    if (named !== undefined) {
      await sessions.rename({ sessionId, title: named });
      await workspaces.resolveBySession(sessionId)?.setTitle(named);
    }
    if (archived === true) {
      await this.#schedules.pauseAll(spaceId);
      await workspaces.archiveSession(sessionId, { stopActivity: true });
    }
    return this.#now(spaceId);
  }

  async addMember({ spaceId, botId }: AddMemberRequest): Promise<Space> {
    const space = inUse(this.#space(spaceId));
    const bot = botIn(botId);
    if (bot === space.leadBotId) throw invalid("That Bot leads the Space");
    await this.#members.add(space, await this.#leadOf(space), bot);
    return this.#now(spaceId);
  }

  removeMember({ spaceId, botId }: RemoveMemberRequest): Space {
    this.#members.remove(inUse(this.#space(spaceId)), botId);
    return this.#now(spaceId);
  }

  #now(spaceId: string): Space {
    const space = this.#records.space(spaceId);
    if (space === undefined) throw new Error("The Space is gone");
    return space;
  }

  /** One that there is something to change in. */
  #space(id: string): Space {
    const space = this.#records.space(id);
    if (space === undefined) throw invalid(`There is no Space "${id}"`);
    if (id === DEFAULT_SPACE) {
      throw new RemoteError("UnsupportedOperationError", "The default Space stays as it is", {});
    }
    return space;
  }

  async #leadOf({ id }: Space): Promise<Agent> {
    const sessions: SessionController = this.#ctx.sessionController;
    const found = await sessions.resolveAgent(id as SessionId);
    if ("error" in found) throw new Error("The Space can't be reached", { cause: found.error });
    return found.agent;
  }

  /** `kept` are those that the Space has already, which stay though they may have gone meanwhile. */
  async #pathsIn(choices: FolderChoice[], kept: string[] = []): Promise<string[]> {
    if (choices.length > MOST_FOLDERS) throw invalid(`A Space can have ${MOST_FOLDERS} folders at most`);
    const paths = await Promise.all(
      choices.map(async ({ folder }) => {
        if (folder.case === "path") return allowed(this.#ctx, folder.value);
        const path = pathOf(this.#ctx, folder.value ?? "");
        if (path === undefined) throw invalid("No Space works in a folder with that id");
        return kept.includes(path) ? path : allowed(this.#ctx, path);
      }),
    );
    return [...new Set(paths)];
  }

  /** A workspace of dsh's for this Space alone, whoever else works in these folders. */
  async #workspaceFor(title: string, folders: string[]): Promise<Workspace> {
    const workspaces: WorkspaceRegistry = this.#ctx.workspaceRegistry;
    const own = await this.#ownFolder();
    // Of a folder that has a workspace already, dsh gives that one.
    const workspace = await workspaces.create(own, title);
    if (folders.length > 0) {
      await workspaces.environments.setResources(workspace.defaultEnvironmentId, folders.map(resource));
      await rmdir(own);
    }
    return workspace;
  }

  /** Agents at work go on in the folders they have until their turn ends. */
  async #setFolders(space: Space, choices: FolderChoice[]): Promise<void> {
    const workspaces: WorkspaceRegistry = this.#ctx.workspaceRegistry;
    const { environments } = workspaces;
    const workspace = workspaces.resolveBySession(space.id as SessionId);
    if (workspace === undefined) {
      throw new RemoteError("UnsupportedOperationError", "This Space has no workspace in dsh", {});
    }
    const had = environments.require(workspace.defaultEnvironmentId).resources.map(({ path }) => path);
    const picked = await this.#pathsIn(choices, had);
    // What the agents have made in the Space's own folder stays in their reach.
    const all = [...picked, ...had.filter((path) => isOwn(this.#ctx, path))];
    if (all.length === 0) all.push(await this.#ownFolder());
    await environments.setResources(workspace.defaultEnvironmentId, all.map(resource));
    this.#records.saveSpace({ ...this.#now(space.id), folders: foldersOf(this.#ctx, space.id) });
  }

  /** Makes an empty one inside dsh's. */
  async #ownFolder(): Promise<string> {
    const { home }: ProfileContext = this.#ctx.profileContext;
    const own = join(home, OWN_FOLDERS, randomUUID());
    await mkdir(own, { recursive: true });
    return own;
  }
}

const resource = (path: string) => ({ kind: "dir", path }) as const;

function titleOf(typed: string): string {
  const title = typed.trim();
  if (title === "" || title.length > LONGEST_TITLE) {
    throw invalid(`A Space has a name of ${LONGEST_TITLE} characters at most`);
  }
  return title;
}

function botIn(id: string): BotId {
  const bot = BOT_IDS.find((one) => one === id);
  if (bot === undefined) throw invalid(`There is no Bot "${id}"`);
  return bot;
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
