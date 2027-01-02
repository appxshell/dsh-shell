// Saves a deliverable's file where the person wants it. Phones have no such place yet.

// eslint-disable-next-line unicorn/prefer-node-protocol -- NSH declares its types without it
import { unlink, writeFile } from "fs/promises";

import { platform } from "nsh";
import { FileDialog } from "nsh/desktop";

import type { Connection } from "../connection/index";
import type { Version } from "./deliverables";
import { whole } from "./files";

export const CAN_SAVE = ["macos", "windows", "linux"].includes(platform.os);

/** NSH writes no more at once, and can't add to a file. */
const MOST = 64 << 20;

/** Whether it is saved now: not when the person thinks better of it. Throws `TooLarge` for a file that is. */
export async function save(host: Connection, { url, name }: Version): Promise<boolean> {
  const path = await FileDialog.saveFile({ fileName: name });
  if (path === null) return false;
  const file = await whole(host, url, MOST);
  try {
    await writeFile(path, file);
  } catch (error) {
    // Half a file looks like a whole one.
    await unlink(path).catch(() => {});
    throw error;
  }
  return true;
}
