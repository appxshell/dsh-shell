// Whether the person uses the dsh on this computer, and how far that is.

import { signal, Storage } from "nsh";
import { Link } from "xshell-link-nsh";

import { CAN_HOST, codeOfRunning, type Here, startHere, stopHere } from "../connection/here";
import { failureInWords } from "./failures";

export type ThisComputer =
  /** The person doesn't use it, or hasn't said. */
  | { state: "unused" }
  | { state: "starting" }
  /** This app is the host. */
  | { state: "host"; host: Here }
  /** `dsh-shell` is the host, and this app is paired with it as `id`. */
  | { state: "joined"; id: string }
  | { state: "failed"; why: string };

/** What the person answered when the app was first opened: `here` or `elsewhere`. */
const ANSWER = "use-dsh";
/** The identity of this computer's host among the joined ones, from when `dsh-shell` was the host. */
const IDENTITY = "this-computer";

const answer = signal(CAN_HOST ? await Storage.getItem(ANSWER) : "elsewhere");
const identity = signal(await Storage.getItem(IDENTITY));
// Someone who uses it sees from the start that it is being looked for.
const current = signal<ThisComputer>({ state: answer() === "here" ? "starting" : "unused" });
/** Settles once the host runs, or can't. */
let starting: Promise<void> | undefined;

/** Tracked where it is read, like the two below. */
export const thisComputer = (): ThisComputer => current();
/** Whether the person has still to say which dsh they use. */
export const unanswered = () => answer() === null;
/** Whether a joined host is this computer, which the app shows as such. */
export const isThisComputer = (id: string) => current().state !== "unused" && id === identity();

/** Whether this app is the host here, or about to be: then others use it too. */
export const isHost = ({ state }: ThisComputer) => state === "starting" || state === "host";

/** Goes on with what the person chose before. The app's client has been started by then. */
export async function resume() {
  if (answer() === "here") await start();
}

export async function useThisComputer() {
  await remember("here");
  await start();
}

export async function useAnother() {
  await remember("elsewhere");
}

/** Devices are disconnected, and a dsh that this app started is stopped. */
export async function stopUsingThisComputer() {
  await leave();
  current.set({ state: "unused" });
  await remember("elsewhere");
}

/** Lets go of the host before the app ends, or the dsh it started would go on without it. */
export async function leave() {
  await starting;
  if (current().state === "host") await stopHere();
}

async function remember(said: "here" | "elsewhere") {
  answer.set(said);
  await Storage.setItem(ANSWER, said);
}

function start(): Promise<void> {
  if (current().state === "host") return Promise.resolve();
  starting ??= begin().finally(() => {
    starting = undefined;
  });
  return starting;
}

async function begin() {
  current.set({ state: "starting" });
  try {
    current.set({ state: "host", host: await startHere() });
  } catch (error) {
    const other = error instanceof Error && "code" in error && error.code === "ERR_HOST_ALREADY_RUNNING";
    current.set(other ? await join() : { state: "failed", why: failureInWords(error) });
  }
}

/** Pairs with the program that is the host here, unless that was done before. */
async function join(): Promise<ThisComputer> {
  const before = (await Link.hosts())().find(({ id }) => id === identity());
  if (before) return { state: "joined", id: before.id };
  try {
    const { id } = await Link.pair(await codeOfRunning());
    identity.set(id);
    await Storage.setItem(IDENTITY, id);
    return { state: "joined", id };
  } catch (error) {
    return { state: "failed", why: failureInWords(error) };
  }
}
