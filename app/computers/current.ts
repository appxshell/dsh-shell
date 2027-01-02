// The computer whose dsh the person uses now, of those that this device can use.

import { signal, Storage } from "nsh";
import { Link } from "xshell-link-nsh";

import { isThisComputer, thisComputer } from "./this-computer";

/** The computer that the person picked last, by its id among the joined ones, or none for the one that the app runs on. */
const PICKED = "computer";

const hosts = await Link.hosts();
const picked = signal((await Storage.getItem(PICKED)) ?? "");

/** All are tracked where they are read. */
export const joined = () => hosts().filter(({ id }) => !isThisComputer(id));

type Current = { at: "here" } | { at: "joined"; id: string };

/**
 * The one that the person picked. Without one, or when it is gone, this computer if its dsh is used, otherwise the
 * first.
 */
export function current(): Current | undefined {
  const other = joined().find(({ id }) => id === picked());
  if (other !== undefined) return { at: "joined", id: other.id };
  if (thisComputer().state !== "unused") return { at: "here" };
  const first = joined()[0];
  return first && { at: "joined", id: first.id };
}

/** A joined one by its id, or this computer. */
export function pick(id: string | undefined) {
  picked.set(id ?? "");
  void Storage.setItem(PICKED, id ?? "");
}
