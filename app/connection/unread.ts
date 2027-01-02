// The spaces in which somebody has said something that the person hasn't seen yet. What they have seen is kept on this
// device, so that it also knows what came while the app was closed.

import { type Message, Role } from "@appxshell/dsh-protocol/a2a";
import { ListSpaceTimelineResponseSchema, type Space } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { cleanup, computed, effect, signal, Storage, untracked } from "nsh";

import { type Followed, isSpoken, LENIENT } from "./follow";

/** The last message of each space, by the space's id. */
type Last = Record<string, string>;

/** How many of the latest messages are read to find one in which somebody says something. */
const ENOUGH = 20;

/** `computer` tells this host from the others, and `looking` the space that the person has before them. */
export function unreadIn(followed: Followed, computer: string, looking: () => string | undefined) {
  const key = `seen:${computer}`;
  const last = signal<Last>({});
  const seen = signal<Last | undefined>(undefined);
  let stopped = false;

  const keep = (now: Last) => {
    seen.set(now);
    void Storage.setItem(key, JSON.stringify(now));
  };

  const catchUp = async (spaces: Space[]) => {
    const found: Last = {};
    for (const { id: spaceId } of spaces) {
      try {
        // eslint-disable-next-line no-await-in-loop -- nobody waits for it, so it takes no more than one call at a time
        const answer = await followed.host.call("ListSpaceTimeline", { spaceId, pageSize: ENOUGH, pageToken: "" });
        const message = fromJson(ListSpaceTimelineResponseSchema, answer, LENIENT).messages.findLast(isSpoken);
        if (message !== undefined) found[spaceId] = fromOthers(message);
      } catch {
        // The stream breaks off too, and it is read again after that.
      }
      if (stopped) return;
    }
    // What was said meanwhile is newer.
    last.set({ ...found, ...last() });
    // Nothing is new to someone who sees all of it for the first time.
    if (seen() === undefined) keep({ ...found });
  };

  const wasRead = signal(false);
  void Storage.getItem(key).then((kept) => {
    if (kept !== null) seen.set(JSON.parse(kept) as Last);
    wasRead.set(true);
  });
  const there = computed(() => wasRead() && followed.spaces() !== undefined);
  effect(() => {
    if (followed.opened() > 0 && there()) untracked(() => void catchUp(followed.spaces() ?? []));
  });
  const stop = followed.onMessage((message) => {
    if (isSpoken(message)) last.set({ ...last(), [message.contextId]: fromOthers(message) });
  });
  effect(() => {
    const spaceId = looking();
    if (spaceId === undefined) return;
    const message = last()[spaceId];
    untracked(() => {
      const known = seen();
      if (message !== undefined && known !== undefined && known[spaceId] !== message) {
        keep({ ...known, [spaceId]: message });
      }
    });
  });
  cleanup(() => {
    stopped = true;
    stop();
  });

  /** Tracked where it is read. */
  return (spaceId: string) => {
    const message = last()[spaceId] ?? "";
    return message !== "" && seen() !== undefined && seen()?.[spaceId] !== message;
  };
}

/** Empty for what the person said themselves, here or on another device: then they have seen what was before it. */
const fromOthers = ({ role, messageId }: Message) => (role === Role.AGENT ? messageId : "");
