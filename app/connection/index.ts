// How the app reaches a server. Everything above this asks a `Connection` and doesn't know what carries it.

import type { JsonValue } from "@bufbuild/protobuf";

/** The methods of the DSH protocol that the app calls. */
export type Method = "ListSpaces" | "ListTasks";

/** One server, spoken to in the DSH protocol. Messages are proto JSON. */
export interface Connection {
  /**
   * Calls a method. Rejects with a `ServerError` when the server refuses, and with link's own error when it can't be
   * reached.
   */
  call(method: Method, request: Record<string, string | number | boolean>): Promise<JsonValue>;
  /** Opens `Sync`. */
  sync(): Changes;
}

/** An open `Sync`. */
export interface Changes {
  /**
   * The next frame, or `undefined` when the server has ended it: opening it again tells why. Rejects when it can't be
   * opened, or when the connection broke off.
   */
  next(): Promise<JsonValue | undefined>;
  close(): void;
}

/** A failure that the server names, by the names in `docs/reference/protocol.md`. */
export class ServerError extends Error {
  override readonly name: string;

  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}
