// How the app reaches a host. Everything above this asks a `Connection` and doesn't know what carries it.

import type { JsonValue } from "@bufbuild/protobuf";

/** The methods of the DSH protocol that the app calls. */
export type Method =
  | "AddMcpServer"
  | "AddMember"
  | "CancelTask"
  | "CreateSchedule"
  | "CreateSpace"
  | "DeleteMemory"
  | "DeleteSchedule"
  | "EditMemory"
  | "GetSpaceContents"
  | "GetTask"
  | "ListMemory"
  | "ListSchedules"
  | "ListSpaceActivity"
  | "ListSpaces"
  | "ListSpaceTimeline"
  | "ListTasks"
  | "OpenFile"
  | "RemoveMcpServer"
  | "RemoveMember"
  | "RemoveSkill"
  | "RenderPreview"
  | "RunSchedule"
  | "SaveSkill"
  | "SendMessage"
  | "UpdateSchedule"
  | "UpdateSpace";

/** A method's request, as proto JSON. */
export type Request = Record<string, JsonValue>;

/** One host, spoken to in the DSH protocol. Messages are proto JSON. */
export interface Connection {
  /**
   * Whether the host is on the computer that this app runs on. Only there can it be told to run a program, or where a
   * folder is.
   */
  here: boolean;
  /**
   * Calls a method. Rejects with a `HostError` when the host refuses, and with link's own error when it can't be
   * reached.
   */
  call(method: Method, request: Request): Promise<JsonValue>;
  /** Opens `Sync`. */
  sync(): Changes;
}

/** An open `Sync`. */
export interface Changes {
  /**
   * The next frame, or `undefined` when the host has ended it: opening it again tells why. Rejects when it can't be
   * opened, or when the connection broke off.
   */
  next(): Promise<JsonValue | undefined>;
  close(): void;
}

/** A failure that the host names, by the names in `docs/reference/protocol.md`. */
export class HostError extends Error {
  override readonly name: string;

  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}
