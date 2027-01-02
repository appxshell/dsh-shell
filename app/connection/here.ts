// The host in this app's own process. Only desktops have one, so this is the only file that loads the module, and it does
// so when it is asked to.

import type { JsonValue } from "@bufbuild/protobuf";
import type { HostModule, HostStatus, PairingCode } from "dsh-host-nsh/native";
import { platform } from "nsh";

import { type Changes, type Connection, HostError } from "./index";

export type { HostStatus, PairingCode } from "dsh-host-nsh/native";

/** Whether this device can be a host. The same systems are the module's `"targets"` in `nsh.json`. */
export const CAN_HOST = ["macos", "windows", "linux"].includes(platform.os);

/** The host on this computer, while it runs. */
export interface Here {
  connection: Connection;
  /** What stands between the person and their work. Tracked where it is read. */
  status: () => HostStatus;
  /** Makes a code that lets one device pair. */
  createCode: () => Promise<PairingCode>;
  /**
   * Adds our plugin to dsh, or replaces another version of it, and resolves once `status` tells how things stand with
   * it. Only with the person's yes. Rejects with a code that begins with `ERR_SETUP_`, like `keepKey`.
   */
  addPlugin: () => Promise<void>;
  /** Gives dsh a model key that DeepSeek takes. */
  keepKey: (key: string) => Promise<void>;
}

/**
 * Starts the host, or finds the one that this app has started already. Rejects with the code `ERR_HOST_ALREADY_RUNNING`
 * while another program, `dsh-shell`, is the host on this computer.
 */
export async function startHere(): Promise<Here> {
  const host = await load();
  await host.start();
  return {
    connection: inProcess(host),
    status: await host.status(),
    createCode: () => host.createCode(),
    addPlugin: () => host.addPlugin(),
    keepKey: (key) => host.keepKey(key),
  };
}

/** Lets go of the devices, and stops the dsh that the host started. */
export async function stopHere(): Promise<void> {
  await (await load()).stop();
}

/** A code to pair this app with the program that is the host on this computer in its place. */
export async function codeOfRunning(): Promise<string> {
  return (await load()).codeOfRunning();
}

async function load(): Promise<HostModule> {
  return (await import("dsh-host-nsh/native")).Host;
}

function inProcess(host: HostModule): Connection {
  return {
    here: true,
    call: (method, request) => answered(host.call(method, JSON.stringify(request)).then(parse)),
    sync: () => sync(host),
  };
}

function sync(host: HostModule): Changes {
  const opening = answered(host.sync());
  // Whoever reads hears of it from `next`.
  opening.catch(() => {});
  return {
    async next() {
      const frame = await answered((await opening).next());
      return frame === null ? undefined : parse(frame);
    },
    close: () =>
      void opening.then(
        (stream) => stream.close(),
        () => {},
      ),
  };
}

const parse = (json: string) => JSON.parse(json) as JsonValue;

/** A refusal comes with the protocol's name for it as its code; what is the module's own begins with `ERR_`. */
async function answered<T>(answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (typeof code !== "string" || code.startsWith("ERR_")) throw error;
    throw new HostError(code, (error as Error).message);
  }
}
