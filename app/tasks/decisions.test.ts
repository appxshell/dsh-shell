import { PartSchema } from "@appxshell/dsh-protocol/a2a";
import { create } from "@bufbuild/protobuf";
import { expect, test } from "nsh/test";

import { settledIn } from "./decisions";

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
