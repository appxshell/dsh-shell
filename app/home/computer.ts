// The computer whose dsh the app shows now, whichever way the app reaches it.

import type { Here } from "../connection/here";
import type { Connection } from "../connection/index";
import type { Line } from "./HostLine";

/** The functions are tracked where they are read. */
export interface Computer {
  /** Tells it from the others, for as long as this device uses it. */
  id: string;
  name: () => string;
  /** How it is, in a word or two. */
  state: () => { text: string; well: boolean };
  /** What is known to be wrong on the computer itself, which then is why it doesn't answer. */
  trouble?: () => Line | undefined;
  connection: Connection;
  /** The host itself, when that is this app. */
  host?: Here;
}
