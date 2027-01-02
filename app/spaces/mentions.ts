// Naming a Bot or another space in what the person writes: whom they can name, what they have begun to, and whom a text
// names.

import type { Followed } from "../connection/follow";
import { bots } from "./bots";
import { DEFAULT_SPACE, nameIn } from "./SpaceList";

/** Someone to name. */
export interface Named {
  kind: "bot" | "space";
  id: string;
  name: string;
  /** What a Bot does. */
  about: string;
}

/** Whom the person can name in a space. Its own lead is left out of a choice: what they say goes there anyhow. */
export function namedIn(followed: Followed, spaceId: string): Named[] {
  const spaces = (followed.spaces() ?? []).filter(
    ({ id, title }) => id !== DEFAULT_SPACE && id !== spaceId && title !== "",
  );
  return [
    ...bots().map(({ value: id, label: name, description: about }) => ({ kind: "bot" as const, id, name, about })),
    ...spaces.map(({ id }) => ({ kind: "space" as const, id, name: nameIn(followed, id), about: "" })),
  ];
}

/** No name begins inside a mail address. */
const AT = /(?<![\w.%+-])@/g;

/** What the person has written of a name up to the caret, and where its "@" is. */
export interface Begun {
  at: number;
  name: string;
}

export function begunAt(text: string, caret: number): Begun | undefined {
  const at = [...text.slice(0, caret).matchAll(AT)].at(-1)?.index;
  if (at === undefined) return undefined;
  const name = text.slice(at + 1, caret);
  return name.includes("\n") ? undefined : { at, name };
}

/** Those whose name has in it what was written, the ones that begin with it first. None once a name is written out. */
export function matching(all: readonly Named[], begun: string): Named[] {
  const written = begun.toLowerCase();
  if (all.some(({ name }) => `${name.toLowerCase()} ` === written)) return [];
  const found = all.filter(({ name }) => name.toLowerCase().includes(written));
  const begins = ({ name }: Named) => name.toLowerCase().startsWith(written);
  return [...found.filter(begins), ...found.filter((one) => !begins(one))];
}

/** Whom a text names, each once. Where several names fit, the longest is meant. */
export function namesIn(all: readonly Named[], text: string): Named[] {
  const longestFirst = all.toSorted((a, b) => b.name.length - a.name.length);
  const found = [...text.matchAll(AT)].map(({ index }) => {
    const rest = text.slice(index + 1).toLowerCase();
    // "@Writers" is somebody else, and in Chinese no space has to follow a name.
    return longestFirst.find(({ name }) => rest.startsWith(name.toLowerCase()) && !/^\w/.test(rest.slice(name.length)));
  });
  return [...new Set(found)].filter((one) => one !== undefined);
}

/**
 * The Bots that a text is for. None when it is for the lead: also when it names another space, which only a lead can
 * write to.
 */
export function writtenTo(all: readonly Named[], text: string): string[] {
  const names = namesIn(all, text);
  return names.some(({ kind }) => kind === "space") ? [] : names.map(({ id }) => id);
}
