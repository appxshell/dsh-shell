// What was handed to the person: files that the leads of their spaces made, each with every version that they kept. The
// tasks have them.

import type { Artifact, Task } from "@appxshell/dsh-protocol/a2a";
import { DeliverableSchema } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";

import { LENIENT } from "../connection/follow";

export interface Version {
  /** From 1. */
  number: number;
  /** What the host knows its file by. */
  url: string;
  /** The file's own name. */
  name: string;
  /** What the lead says it is. */
  description: string;
  taskId: string;
  /** In milliseconds. */
  deliveredAt: number;
}

export interface Deliverable {
  id: string;
  spaceId: string;
  /** The latest first. There is one at least. */
  versions: [Version, ...Version[]];
}

/** The one with the latest version first. */
export function deliverablesOf(tasks: Task[]): Deliverable[] {
  const found = new Map<string, Deliverable>();
  for (const artifact of tasks.flatMap(({ artifacts }) => artifacts)) {
    const read = versionOf(artifact);
    if (read === undefined) continue;
    const { spaceId, version } = read;
    const known = found.get(artifact.artifactId);
    if (known === undefined) found.set(artifact.artifactId, { id: artifact.artifactId, spaceId, versions: [version] });
    else known.versions.push(version);
  }
  for (const { versions } of found.values()) versions.sort((one, other) => other.number - one.number);
  return [...found.values()].toSorted((one, other) => other.versions[0].deliveredAt - one.versions[0].deliveredAt);
}

function versionOf({ parts, description, metadata }: Artifact): { spaceId: string; version: Version } | undefined {
  const details = metadata?.["dsh.deliverable"];
  const [part] = parts;
  if (details === undefined || part?.content.case !== "url") return undefined;
  const { spaceId, taskId, version: number, deliveredAt } = fromJson(DeliverableSchema, details, LENIENT);
  return {
    spaceId,
    version: {
      number,
      url: part.content.value,
      name: part.filename,
      description,
      taskId,
      deliveredAt: deliveredAt === undefined ? 0 : timestampMs(deliveredAt),
    },
  };
}
