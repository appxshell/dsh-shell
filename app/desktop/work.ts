// What a host has at work and waiting, whether a window shows it or not.

import { TaskState } from "@appxshell/dsh-protocol/a2a";
import { cleanup, effect, signal, untracked } from "nsh";

import { follow, type Followed } from "../connection/follow";
import type { Here } from "../connection/here";
import { needsYou } from "../tasks/TaskList";

/** The accessors are tracked where they are read. */
export interface Work {
  /** How many tasks wait for the person. */
  waiting: () => number;
  /**
   * Whether ending the host would stop something: a task, or a lead, also one that holds on for an approval. A question
   * that its lead no longer waits for can be answered after the next start, and a dsh that doesn't answer does
   * nothing.
   */
  underWay: () => boolean;
}

/** Follows the host that is in this app, while there is one and the component that calls this is there. */
export function followWork(host: () => Here | undefined): Work {
  const followed = signal<Followed | undefined>(undefined);
  effect(() => {
    const connection = host()?.connection;
    if (connection === undefined) return;
    const current = untracked(() => follow(connection));
    followed.set(current);
    cleanup(() => {
      current.stop();
      followed.set(undefined);
    });
  });

  const tasks = () => followed()?.tasks() ?? [];
  const answering = () => (followed()?.spaces() ?? []).some(({ id }) => followed()?.work(id).working);
  return {
    waiting: () => tasks().filter(({ status }) => needsYou(status?.state)).length,
    underWay: () => host()?.status().state === "ready" && (tasks().some(isUnderWay) || answering()),
  };
}

const isUnderWay = ({ status }: ReturnType<Followed["tasks"]>[number]) =>
  status?.state === TaskState.WORKING || status?.state === TaskState.SUBMITTED;
