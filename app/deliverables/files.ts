// Reads the files behind deliverables from the host: whole, piece by piece, or as pictures of their pages.

// eslint-disable-next-line unicorn/prefer-node-protocol -- NSH declares its types without it
import { Buffer } from "buffer";

import type { JsonValue } from "@bufbuild/protobuf";

import type { Connection } from "../connection/index";

/** The file is larger than the app shows. */
export class TooLarge extends Error {}

// Read here and not through the schemas, whose own reading of bytes is slow for so many.
interface Piece {
  data?: string;
  size?: string;
}
interface Page {
  image?: string;
  pageCount?: number;
}

/** The file's bytes from the first to the last, as they come. */
export async function* pieces(host: Connection, url: string, most = Infinity): AsyncGenerator<Uint8Array> {
  let offset = 0;
  let size: number;
  do {
    // eslint-disable-next-line no-await-in-loop -- each piece says where the next begins
    const piece = (await host.call("OpenFile", { url, offset: String(offset) })) as JsonValue & Piece;
    const data = Buffer.from(piece.data ?? "", "base64");
    size = Number(piece.size ?? 0);
    if (size > most) throw new TooLarge();
    if (data.length === 0 && offset < size) throw new Error("The file broke off");
    offset += data.length;
    yield data;
  } while (offset < size);
}

/** The whole file. Throws `TooLarge` when it has more bytes than `most`. */
export async function whole(host: Connection, url: string, most: number): Promise<Buffer> {
  const read: Uint8Array[] = [];
  for await (const piece of pieces(host, url, most)) read.push(piece);
  return Buffer.concat(read);
}

export interface Picture {
  /** Its address. */
  src: string;
  /** In pixels. */
  width: number;
  /** How many there are of the document. */
  pages: number;
}

/** One of the pages of a document, from 1. */
export async function picture(host: Connection, url: string, page: number): Promise<Picture> {
  const { image = "", pageCount: pages = 0 } = (await host.call("RenderPreview", { url, page })) as JsonValue & Page;
  // A PNG has its width in the same place always.
  const width = Buffer.from(image.slice(0, 32), "base64").readInt32BE(16);
  return { src: `data:image/png;base64,${image}`, width, pages };
}
