// A deliverable: a file that a lead handed to the person, kept as it was each time. Upstream's `present` only says where
// the file is, and the file can change or go. How its copies are read is in `files.ts`.

import { createHash } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { type Artifact, ArtifactSchema, type Task } from "@appxshell/dsh-protocol/a2a";
import { type Deliverable, DeliverableSchema } from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { type Timestamp, timestampMs, timestampNow } from "@bufbuild/protobuf/wkt";
import type { PresentedFile } from "@deepseek-ai/dsh-tool-present/types";

/** Where every version is kept, inside dsh's folder: by deliverable, then by version. */
export const FOLDER = join("dsh-shell", "deliverables");

/** Where an artifact's metadata holds its `Deliverable`, when it is one. */
const DELIVERABLE = "dsh.deliverable";

/** Where in `FOLDER` the copy of a version is. */
export const placeOf = (artifactId: string, version: number, filename: string): string =>
  join(artifactId, String(version), filename);

/**
 * Keeps a copy of the file as the next version, and returns it as an artifact of the task. The same file handed over
 * again in the same Space is another version of one deliverable. `messageId` is the message that it comes with, and
 * `tasks` are all there are.
 */
export async function keep(
  folder: string,
  file: PresentedFile,
  messageId: string,
  task: Task,
  tasks: Iterable<Task>,
): Promise<Artifact> {
  const { id: taskId, contextId: spaceId } = task;
  const artifactId = createHash("sha256").update(`${spaceId}\0${file.path}`).digest("hex").slice(0, 32);
  const version =
    1 +
    Math.max(
      0,
      ...versions(tasks).flatMap(([{ artifactId: id }, { version: earlier }]) => (id === artifactId ? [earlier] : [])),
    );
  const filename = basename(file.path);
  const place = join(folder, placeOf(artifactId, version, filename));
  await mkdir(dirname(place), { recursive: true, mode: 0o700 });
  await copyFile(file.path, place);

  const details = create(DeliverableSchema, { spaceId, taskId, version, deliveredAt: timestampNow(), messageId });
  return create(ArtifactSchema, {
    artifactId,
    name: filename,
    description: file.description ?? "",
    parts: [{ content: { case: "url", value: `dsh-file:${artifactId}/${version}` }, filename }],
    metadata: { [DELIVERABLE]: toJson(DeliverableSchema, details) },
  });
}

/** The latest version of each deliverable, of one Space or of all, the last handed over first. */
export function latest(tasks: Iterable<Task>, spaceId = ""): Artifact[] {
  const found = new Map<string, [Artifact, Deliverable]>();
  for (const [artifact, details] of versions(tasks)) {
    if (spaceId !== "" && details.spaceId !== spaceId) continue;
    const known = found.get(artifact.artifactId);
    if (known === undefined || known[1].version < details.version) found.set(artifact.artifactId, [artifact, details]);
  }
  return [...found.values()]
    .toSorted(([, one], [, other]) => time(other.deliveredAt) - time(one.deliveredAt))
    .map(([artifact]) => artifact);
}

/** Every version of every deliverable. */
export function versions(tasks: Iterable<Task>): [Artifact, Deliverable][] {
  return [...tasks]
    .flatMap(({ artifacts }) => artifacts)
    .flatMap((artifact): [Artifact, Deliverable][] => {
      const details = artifact.metadata?.[DELIVERABLE];
      return details === undefined ? [] : [[artifact, fromJson(DeliverableSchema, details)]];
    });
}

function time(timestamp: Timestamp | undefined): number {
  return timestamp === undefined ? 0 : timestampMs(timestamp);
}
