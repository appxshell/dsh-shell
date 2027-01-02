// What the person has begun to say in each space and not sent. It stays while they look elsewhere, until the app ends.

import { signal } from "nsh";

const drafts = signal<Record<string, string>>({});
const wanted = signal("");

/** Tracked where it is read. */
export const draftOf = (spaceId: string) => drafts()[spaceId] ?? "";

export const setDraft = (spaceId: string, text: string) => drafts.set({ ...drafts(), [spaceId]: text });

/** Puts something before what is there already, and the person goes on writing. */
export function addToDraft(spaceId: string, beginning: string) {
  const before = draftOf(spaceId);
  if (!before.startsWith(beginning)) setDraft(spaceId, beginning + before);
  wanted.set(spaceId);
}

/** The space in which the person is to go on writing at once, until `written` is called. */
export const toWriteIn = () => wanted();
export const written = () => wanted.set("");

export const forgetDrafts = () => drafts.set({});
