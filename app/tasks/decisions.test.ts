import { PartSchema } from "@appxshell/dsh-protocol/a2a";
import { DecisionSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import { expect, test } from "nsh/test";

import { actionOf, settledIn } from "./decisions";

const action = (toolInput: string, text = "Because") => actionOf({ ...create(DecisionSchema, { toolInput }), text });

test("of a tool that runs no command, all it would be run with shows", () => {
  const input = { description: "Of an issue", file_path: "/a/b.txt", lines: [1, 2] };
  expect(action(JSON.stringify(input))).toEqual({
    what: "",
    why: "Because",
    reach: "",
    command: "",
    rest: "description: Of an issue\nfile_path: /a/b.txt\nlines: [1,2]",
  });
});

test("nothing is lost that isn't in the form dsh's own tools have it", () => {
  expect(action('{"command":["rm","-r"],"justification":"Mine"}').rest).toBe(
    'command: ["rm","-r"]\njustification: Mine',
  );
  expect(action("no JSON").rest).toBe("no JSON");
  expect(action("[1]").rest).toBe("[1]");
});

test("a tool of an MCP server is called what the person calls the server, and then its own name", () => {
  const decision = { id: "1", kind: "KIND_APPROVAL", tool: "mcp__maps-2__find__route", toolInput: "{}" };
  const asked = create(PartSchema, {
    content: { case: "text", value: "My maps" },
    metadata: { "dsh.decision": decision },
  });
  const answered = create(PartSchema, { metadata: { "dsh.answer": { decisionId: "1", verdict: "VERDICT_ALLOWED" } } });
  const [settled] = settledIn([asked, answered]);
  expect(settled?.asked.tool).toBe("My maps · find__route");
  expect(settled?.asked.text).toBe("");
});
