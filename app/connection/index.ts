// How the app reaches a server. Everything above this asks a `Connection` and doesn't know what carries it.

import type { JsonValue } from "@bufbuild/protobuf";

/** One server, spoken to in the DSH protocol. Messages are proto JSON. */
export interface Connection {
  /**
   * Calls a method. Rejects with a `ServerError` when the server refuses, and with link's own error when it can't be
   * reached.
   */
  call(method: string, request: JsonValue): Promise<JsonValue>;
  /** Opens `Sync`. */
  sync(): Changes;
}

/** An open `Sync` stream. */
export interface Changes {
  /** The next frame. Rejects when the stream broke off, with the reason. */
  next(): Promise<JsonValue>;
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

/** Reads one answer of the server's: what came of the call, or the failure, thrown. */
export function outcome(line: string): JsonValue {
  const answer = JSON.parse(line) as { result?: JsonValue; error?: { name: string; message: string } };
  if (answer.error !== undefined) throw new ServerError(answer.error.name, answer.error.message);
  return answer.result ?? null;
}
