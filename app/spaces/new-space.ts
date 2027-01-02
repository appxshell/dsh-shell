// Making a space, and the folders there are to pick from.

import {
  type CreateSpaceRequest,
  CreateSpaceRequestSchema,
  type Folder,
  SpaceSchema,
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

/** The folders that the spaces work in already, each once. */
export function foldersIn({ spaces }: Followed): Folder[] {
  const folders = (spaces() ?? []).flatMap((space) => space.folders);
  return [...new Map(folders.map((folder) => [folder.id, folder])).values()];
}

/** Why a space couldn't be made. */
export function whyNotMade(error: unknown): string {
  if (error instanceof HostError && error.name === "dshNoFolderError") return t("new.no_folder");
  if (error instanceof HostError && error.name === "dshFolderNotAllowedError") return t("new.folder_not_allowed");
  return inWords(error);
}
