// Making a space and changing one, and the folders there are to pick from.

import {
  type CreateSpaceRequest,
  CreateSpaceRequestSchema,
  type Folder,
  SpaceSchema,
  type UpdateSpaceRequest,
  UpdateSpaceRequestSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, type MessageInitShape, toJson } from "@bufbuild/protobuf";
import { t } from "nsh/i18n";

import { type Followed, LENIENT } from "../connection/follow";
import { type Connection, HostError, type Request } from "../connection/index";
import { inWords } from "../connection/trouble";

/** Returns the id of the new space. */
export async function createSpace(
  host: Connection,
  space: MessageInitShape<typeof CreateSpaceRequestSchema>,
): Promise<string> {
  const request: CreateSpaceRequest = create(CreateSpaceRequestSchema, space);
  const answer = await host.call("CreateSpace", toJson(CreateSpaceRequestSchema, request) as Request);
  return fromJson(SpaceSchema, answer, LENIENT).id;
}

// What comes of these is told to everyone who follows the spaces.

export async function updateSpace(host: Connection, change: MessageInitShape<typeof UpdateSpaceRequestSchema>) {
  const request: UpdateSpaceRequest = create(UpdateSpaceRequestSchema, change);
  await host.call("UpdateSpace", toJson(UpdateSpaceRequestSchema, request) as Request);
}

export async function addMember(host: Connection, spaceId: string, botId: string) {
  await host.call("AddMember", { spaceId, botId });
}

export async function removeMember(host: Connection, spaceId: string, botId: string) {
  await host.call("RemoveMember", { spaceId, botId });
}

/** The folders that the spaces work in already, each once. */
export function foldersIn({ spaces }: Followed): Folder[] {
  const folders = (spaces() ?? []).flatMap((space) => space.folders);
  return [...new Map(folders.map((folder) => [folder.id, folder])).values()];
}

/** Why a space couldn't be made or changed. */
export function whyNotMade(error: unknown): string {
  if (error instanceof HostError && error.name === "dshNoFolderError") return t("new.no_folder");
  if (error instanceof HostError && error.name === "dshFolderNotAllowedError") return t("new.folder_not_allowed");
  return inWords(error);
}
