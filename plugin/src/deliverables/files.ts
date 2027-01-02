// What an app gets of a deliverable: its file in pieces, and its pages as pictures. An address only finds what was handed
// over, and where that is comes from the records, so none leads anywhere else.

import { open, readFile, realpath, stat } from "node:fs/promises";
import { extname, join } from "node:path";

import type { Task } from "@appxshell/dsh-protocol/a2a";
import type { Context } from "@deepseek-ai/cordis";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { OfficeKit } from "@deepseek-ai/dsh-office-kit";
import type { OfficeImageInputExtension, OfficeImagesResult, OfficeSourceKey } from "@deepseek-ai/dsh-office-kit/types";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

import { FOLDER, placeOf, versions } from "./index.ts";

/** The services of dsh that `Files` uses. Without upstream's Office kit, which it looks for itself, nothing has pages. */
export const inject = ["profileContext"];

/** A piece of a file. */
const PIECE = 1 << 20;

/** What has pages. */
const DOCUMENTS = ["doc", "docx", "odt", "odp", "pdf", "ppt", "pptx"] as const;
/** What upstream cuts into pieces itself. It can't be asked for one of them. */
const SHEETS = ["ods", "xls", "xlsx"] as const;

/** Sharp on a phone, and small enough to send. A page that takes more is refused. */
const PICTURE = { dpi: 144, maxPixels: 16_000_000, maxDimension: 8000, maxBytes: 16 << 20 };
const MOST_PIECES_OF_A_SHEET = 50;

export class Files {
  readonly #ctx: Context;
  readonly #tasks: () => Iterable<Task>;

  constructor(ctx: Context, tasks: () => Iterable<Task>) {
    this.#ctx = ctx;
    this.#tasks = tasks;
  }

  /** What the file at this address has from `offset` on, as much as goes at once, and its whole length. */
  async read(url: string, offset: number): Promise<{ data: Uint8Array; size: number }> {
    const file = await open(await this.#find(url));
    try {
      const { size } = await file.stat();
      const data = new Uint8Array(Math.max(0, Math.min(PIECE, size - offset)));
      const { bytesRead } = await file.read(data, 0, data.length, offset);
      return { data: data.subarray(0, bytesRead), size };
    } finally {
      await file.close();
    }
  }

  /** A page of it, from 1, as a PNG. */
  async render(url: string, page: number): Promise<{ image: Uint8Array; pageCount: number }> {
    const path = await this.#find(url);
    const extension = extname(path).slice(1).toLowerCase();
    if (isOneOf(SHEETS, extension)) {
      const { images } = await this.#pictures(path, extension, { maxImages: MOST_PIECES_OF_A_SHEET });
      const image = images[page - 1];
      if (image === undefined) throw noPreview("It has no such page");
      return { image: image.png, pageCount: images.length };
    }
    if (!isOneOf(DOCUMENTS, extension)) throw noPreview(`"${extension}" has no pages`);
    const { images, pageCount } = await this.#pictures(path, extension, { pages: [page], maxImages: 1 });
    const [image] = images;
    if (image === undefined) throw noPreview("It has no such page");
    return { image: image.png, pageCount };
  }

  async #pictures(
    path: string,
    extension: OfficeImageInputExtension,
    which: { pages?: number[]; maxImages: number },
  ): Promise<OfficeImagesResult> {
    const kit: OfficeKit | undefined = this.#ctx.get("officeKit");
    if (kit === undefined) throw noPreview("This dsh has no Office kit");
    const { size } = await stat(path);
    // A copy never changes, so one version will do.
    const version = "1";
    const read = async (signal: AbortSignal) => ({ bytes: await readFile(path, { signal }), version });
    const source = { key: path as OfficeSourceKey, version, bytes: size, read };
    try {
      return await kit.renderImages({ extension, source, ...PICTURE, ...which });
    } catch (cause) {
      throw noPreview(cause instanceof Error ? cause.message : String(cause), cause);
    }
  }

  /** Where the file at this address is. */
  async #find(url: string): Promise<string> {
    const { home }: ProfileContext = this.#ctx.profileContext;
    const place = this.#placeOf(url);
    if (place === undefined) throw noFile(url);
    try {
      const path = join(await realpath(join(home, FOLDER)), place);
      // Nothing of ours makes a link there, and one would lead to what was never handed over.
      if ((await realpath(path)) === path && (await stat(path)).isFile()) return path;
    } catch {
      // It is gone.
    }
    throw noFile(url);
  }

  #placeOf(url: string): string | undefined {
    for (const [{ artifactId, parts }, { version }] of versions(this.#tasks())) {
      const [part] = parts;
      if (part?.content.case === "url" && part.content.value === url)
        return placeOf(artifactId, version, part.filename);
    }
    return undefined;
  }
}

function isOneOf<const Name extends string>(names: readonly Name[], name: string): name is Name {
  return (names as readonly string[]).includes(name);
}

function noFile(url: string): RemoteError {
  return new RemoteError("dshNoFileError", `Nothing handed over is at "${url}"`, {});
}

function noPreview(message: string, cause?: unknown): RemoteError {
  return new RemoteError("dshNoPreviewError", message, {}, { cause });
}
