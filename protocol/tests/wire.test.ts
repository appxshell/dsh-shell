import { expect, test } from "bun:test";

import { fromJson, toJson } from "@bufbuild/protobuf";

import task from "../fixtures/task.json";
import versions from "../fixtures/versions.json";
import { TaskSchema, TaskState } from "../gen/a2a_pb.js";
import { TaskDetailsSchema, VersionsSchema } from "../gen/dsh_pb.js";
import { A2A_VERSION, DSH_VERSION } from "../src/index.ts";

// The Rust crate's tests read the same fixtures, so both sides agree on what goes over the wire.

test("a task reads from proto JSON and writes back unchanged", () => {
  const read = fromJson(TaskSchema, task);
  expect(read.status?.state).toBe(TaskState.INPUT_REQUIRED);
  expect(toJson(TaskSchema, read)).toEqual(task);
});

test("a task says what it is and who does it", () => {
  const details = fromJson(TaskDetailsSchema, task.metadata["dsh.task"]);
  expect(details).toMatchObject({ title: "Trip to Kyoto", botId: "researcher" });
  expect(toJson(TaskDetailsSchema, details)).toEqual(task.metadata["dsh.task"]);
});

test("a timestamp reads the same with Rust's UTC offset", () => {
  const status = { ...task.status, timestamp: "2026-12-23T02:28:21+00:00" };
  expect(fromJson(TaskSchema, { ...task, status })).toEqual(fromJson(TaskSchema, task));
});

test("the version constants are the ones both sides exchange", () => {
  expect(toJson(VersionsSchema, fromJson(VersionsSchema, versions))).toEqual({ dsh: DSH_VERSION, a2a: A2A_VERSION });
});
