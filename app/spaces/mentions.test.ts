import { expect, test } from "nsh/test";

import { begunAt, matching, type Named, namesIn, writtenTo } from "./mentions";

const bot = (id: string, name: string): Named => ({ kind: "bot", id, name, about: "" });
const WRITER = bot("writer", "Writer");
const GENERAL = bot("general", "General Bot");
const KYOTO: Named = { kind: "space", id: "s1", name: "京都旅行", about: "" };
const NOTES: Named = { kind: "space", id: "s2", name: "Writer notes", about: "" };
const ALL = [GENERAL, WRITER, KYOTO, NOTES];

test("a name begins at an @ that is in no address", () => {
  expect(begunAt("@", 1)).toEqual({ at: 0, name: "" });
  expect(begunAt("请@Wri", 5)).toEqual({ at: 1, name: "Wri" });
  expect(begunAt("Ask @General B now", 14)).toEqual({ at: 4, name: "General B" });
  expect(begunAt("mail me@home.example", 20)).toBe(undefined);
  expect(begunAt("@Writer\nand", 11)).toBe(undefined);
  expect(begunAt("Later @Writer", 3)).toBe(undefined);
});

test("those who fit what is written are offered until a name is whole", () => {
  expect(matching(ALL, "")).toEqual(ALL);
  expect(matching(ALL, "no")).toEqual([NOTES]);
  expect(matching(ALL, "wr")).toEqual([WRITER, NOTES]);
  expect(matching(ALL, "旅")).toEqual([KYOTO]);
  expect(matching(ALL, "general ")).toEqual([GENERAL]);
  expect(matching(ALL, "Writer ")).toEqual([]);
  expect(matching(ALL, "Writer please")).toEqual([]);
});

test("a text names the longest that fits, once", () => {
  expect(namesIn(ALL, "@Writer and @writer, ask @General Bot")).toEqual([WRITER, GENERAL]);
  expect(namesIn(ALL, "@Writer notes need this")).toEqual([NOTES]);
  expect(namesIn(ALL, "@Writer请改短")).toEqual([WRITER]);
  expect(namesIn(ALL, "@Writers me@Writer @nobody")).toEqual([]);
});

test("what names another space is for the lead", () => {
  expect(writtenTo(ALL, "@Writer Shorter")).toEqual(["writer"]);
  expect(writtenTo(ALL, "@Writer tell @京都旅行")).toEqual([]);
});
