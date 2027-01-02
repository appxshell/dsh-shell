// What the person does with the Bots. What comes of it is told to everyone who follows the host.

import { type Bot, type BotDraft, BotDraftSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type MessageInitShape, toJson } from "@bufbuild/protobuf";

import type { Connection, Request } from "../connection/index";
import { coversOf, examplesOf } from "../spaces/bots";

/** The most characters that each can have, and how many examples there can be. */
export const LONGEST = { name: 40, covers: 200, example: 200, instructions: 8000 };
export const MOST_EXAMPLES = 5;

export const save = (host: Connection, draft: MessageInitShape<typeof BotDraftSchema>) =>
  host.call("SaveBot", toJson(BotDraftSchema, create(BotDraftSchema, draft)) as Request);

export const archive = (host: Connection, botId: string, archived: boolean) =>
  host.call("ArchiveBot", { botId, archived });

/** A Bot that is there, to be changed. */
export const draftOf = (bot: Bot): BotDraft =>
  create(BotDraftSchema, {
    botId: bot.id,
    name: bot.card?.name ?? "",
    covers: coversOf(bot),
    examples: examplesOf(bot),
    instructions: bot.instructions,
  });
