import { DecisionSchema } from "@appxshell/dsh-protocol/dsh";
import { create } from "@bufbuild/protobuf";
import { expect, test } from "nsh/test";

import { actionOf } from "./decisions";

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
