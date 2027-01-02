// What the person has put into a space: read when its page opens, followed from then on, and changed.

import {
  type AddMcpServerRequest,
  AddMcpServerRequestSchema,
  SaveSkillRequestSchema,
  type Skill,
  type SpaceContents,
  SpaceContentsSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { cleanup, effect, signal } from "nsh";
import { t } from "nsh/i18n";

import { type Followed, LENIENT } from "../connection/follow";
import { type Connection, HostError, type Request } from "../connection/index";
import { inWords } from "../connection/trouble";

/** The accessors are tracked where they are read. */
export interface Contents {
  /** `undefined` until it has been read. */
  now: () => SpaceContents | undefined;
  /** Why it can't be read, when it can't. */
  trouble: () => unknown;
}

/** Belongs to the component that calls it, and ends with it. */
export function contentsOf({ host, opened, onContents }: Followed, spaceId: string): Contents {
  const now = signal<SpaceContents | undefined>(undefined);
  const trouble = signal<unknown>(undefined);
  const read = async (stream: number) => {
    try {
      const answer = fromJson(SpaceContentsSchema, await host.call("GetSpaceContents", { spaceId }), LENIENT);
      if (opened() !== stream) return;
      now.set(answer);
      trouble.set(undefined);
    } catch (error) {
      if (opened() === stream) trouble.set(error);
    }
  };
  effect(() => {
    const stream = opened();
    if (stream > 0) void read(stream);
  });
  cleanup(
    onContents((contents) => {
      if (contents.spaceId === spaceId) now.set(contents);
    }),
  );
  return { now, trouble };
}

// What comes of these is told to everyone who follows the space, this page too.

export async function addServer(host: Connection, server: MessageInitShape<typeof AddMcpServerRequestSchema>) {
  const request: AddMcpServerRequest = create(AddMcpServerRequestSchema, server);
  await host.call("AddMcpServer", toJson(AddMcpServerRequestSchema, request) as Request);
}

export async function removeServer(host: Connection, spaceId: string, serverId: string) {
  await host.call("RemoveMcpServer", { spaceId, serverId });
}

export async function saveSkill(host: Connection, spaceId: string, skill: Omit<Skill, "$typeName">) {
  const request = create(SaveSkillRequestSchema, { spaceId, skill });
  await host.call("SaveSkill", toJson(SaveSkillRequestSchema, request) as Request);
}

export async function removeSkill(host: Connection, spaceId: string, skillId: string) {
  await host.call("RemoveSkill", { spaceId, skillId });
}

/** Why something couldn't be changed. What the host says of a server or of what was typed is for the person too. */
export function whyNot(error: unknown): string {
  if (!(error instanceof HostError) || error.name !== "dshServerFailedError") return inWords(error);
  // Node.js's words for it, and the most likely thing to go wrong.
  const program = /spawn (.+) ENOENT/.exec(error.message)?.[1];
  const why = program === undefined ? error.message : t("contents.no_program", { program });
  return t("contents.server_failed", { why });
}
