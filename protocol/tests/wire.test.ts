import { expect, test } from "bun:test";
import { join } from "node:path";

import { fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";

import task from "../fixtures/task.json";
import versions from "../fixtures/versions.json";
import { TaskSchema, TaskState } from "../gen/a2a_pb.js";
import {
  Decision_Kind,
  DecisionSchema,
  DeliverableSchema,
  SyncFrameSchema,
  TaskDetailsSchema,
  VersionsSchema,
} from "../gen/dsh_pb.js";
import { A2A_VERSION, DSH_VERSION } from "../src/index.ts";

// The Rust crate's tests read the same fixtures, so both sides agree on what goes over the wire.

test("a task reads from proto JSON and writes back unchanged", () => {
  const read = fromJson(TaskSchema, task);
  expect(read.status?.state).toBe(TaskState.INPUT_REQUIRED);
  expect(toJson(TaskSchema, read)).toEqual(task);
});

test("what DSH adds to a task is in metadata", () => {
  const details = task.metadata["dsh.task"];
  expect(fromJson(TaskDetailsSchema, details)).toMatchObject({ title: "Trip to Kyoto", botId: "researcher" });
  const [part] = task.status.message.parts;
  const decision = fromJson(DecisionSchema, part?.metadata["dsh.decision"] ?? null);
  expect(decision).toMatchObject({
    kind: Decision_Kind.QUESTION,
    options: [{ label: "Friday" }, { label: "Saturday" }],
  });
  const [artifact] = task.artifacts;
  const deliverable = fromJson(DeliverableSchema, artifact?.metadata["dsh.deliverable"] ?? null);
  expect(deliverable).toMatchObject({ spaceId: "space-1", version: 2 });
});

test("every kind of frame reads and writes back unchanged", async () => {
  const frames = (await Bun.file(join(import.meta.dir, "../fixtures/frames.json")).json()) as JsonValue[];
  const read = frames.map((frame) => fromJson(SyncFrameSchema, frame));
  expect(read.map(({ payload }) => payload.case)).toEqual([
    "versions",
    "space",
    "a2a",
    "a2a",
    "activity",
    "activity",
    "activity",
  ]);
  expect(read.map((frame) => toJson(SyncFrameSchema, frame))).toEqual(frames);
});

test("a timestamp reads the same with Rust's UTC offset", () => {
  const status = { ...task.status, timestamp: "2026-12-23T02:28:21+00:00" };
  expect(fromJson(TaskSchema, { ...task, status })).toEqual(fromJson(TaskSchema, task));
});

test("the version constants are the ones both sides exchange", () => {
  expect(toJson(VersionsSchema, fromJson(VersionsSchema, versions))).toEqual({ dsh: DSH_VERSION, a2a: A2A_VERSION });
});
