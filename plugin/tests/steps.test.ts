// What the use of each tool comes to for the person. That the steps are read from dsh's logs is walked in
// `tests/activity.rs`.

import { expect, test } from "bun:test";

import { Step_Kind as Kind } from "@appxshell/dsh-protocol/dsh";

import { type Names, whatOf } from "../src/activity/steps.ts";

const names: Names = {
  space: (id) => ({ "space-1": "Shop" })[id] ?? "",
  server: (id) => ({ maps: "Town maps" })[id] ?? id,
  skill: (id) => ({ "skill-1": "Invitations" })[id] ?? id,
};

test.each([
  ["web_search", { queries: ["visa Tokyo", "visa Japan"] }, Kind.SEARCHED_WEB, "visa Tokyo · visa Japan", ""],
  ["web_fetch", { url: "https://me:key@visa.example/rules?token=1#a" }, Kind.READ_PAGE, "visa.example/rules", ""],
  ["read", { file_path: "/home/me/notes/trip.md" }, Kind.READ_FILE, "trip.md", ""],
  ["grep", { pattern: "visa" }, Kind.SEARCHED_FILES, "visa", ""],
  ["write", { file_path: "C:\\Users\\me\\trip.md" }, Kind.WROTE_FILE, "trip.md", ""],
  ["bash", { command: "ls -la", description: "See what is there" }, Kind.RAN_COMMAND, "See what is there", ""],
  ["bash", { command: "ls\n  -la" }, Kind.RAN_COMMAND, "ls -la", ""],
  ["skill", { name: "skill-1" }, Kind.USED_SKILL, "Invitations", ""],
  ["team_task_create", { subject: "Opening hours" }, Kind.PLANNED, "Opening hours", ""],
  [
    "subagent",
    { description: "Visa rules", agent_preset: "dsh-shell-bot-researcher", name: "r" },
    Kind.HANDED_WORK,
    "Visa rules",
    "Researcher",
  ],
  ["send_message", { agent: "writer-2", message: "Shorter" }, Kind.HANDED_WORK, "Shorter", "Writer"],
  ["interrupt_agent", { agent: "writer" }, Kind.STOPPED_WORK, "", "Writer"],
  ["send_to_space", { space: "space-1", message: "We open" }, Kind.WROTE_TO_SPACE, "We open", "Shop"],
  ["ask_user_question", { questions: [{ id: "day", question: "Which day?" }] }, Kind.ASKED, "Which day?", ""],
  ["present", { files: [{ path: "/a/one.md" }, { path: "two.md" }] }, Kind.HANDED_OVER, "one.md · two.md", ""],
  ["mcp__maps__find_way", { from: "here" }, Kind.USED_TOOL, "find_way", "Town maps"],
  ["something_new", {}, Kind.UNSPECIFIED, "", "something_new"],
] as const)("%s", (name, given, kind, about, whom) => {
  expect(whatOf({ name, arguments: JSON.stringify(given) }, names)).toEqual({ kind, about, whom });
});

test("looking at how the work stands is no step, and a call that the model got wrong is one without words", () => {
  expect(whatOf({ name: "list_agents", arguments: "{}" }, names)).toBeUndefined();
  const wrong = whatOf({ name: "web_fetch", arguments: '{"url":' }, names);
  expect(wrong).toEqual({ kind: Kind.READ_PAGE, about: "", whom: "" });
});
