import { DecisionSchema } from "@appxshell/dsh-protocol/dsh";
import { create, type JsonObject } from "@bufbuild/protobuf";
import { expect, test } from "nsh/test";

import { actionOf } from "./actions";

const action = (tool: string, input: JsonObject | string, text = "") => {
  const toolInput = typeof input === "string" ? input : JSON.stringify(input);
  return actionOf({ ...create(DecisionSchema, { tool, toolInput }), text });
};
const exactly = (shown: ReturnType<typeof action>) => shown.exactly.map(({ title, text }) => [title, text]);

test("a look at a file says which one, and where it is", () => {
  const look = action("read", { file_path: "/home/me/tax/2026.pdf", limit: 20 });
  expect(look.what).toBe("Reading a file: 2026.pdf");
  expect(exactly(look)).toEqual([["The file", "/home/me/tax/2026.pdf"]]);
  expect(look.details).toBe("read\nfile_path: /home/me/tax/2026.pdf\nlimit: 20");
  const search = action("glob", { pattern: "*.pdf", path: "C:\\tax" });
  expect(search.what).toBe("Looking through files: *.pdf");
  expect(exactly(search)).toEqual([["Where it looks", "C:\\tax"]]);
});

test("a change to a file shows what goes in and out", () => {
  const edit = action("edit", { file_path: "/a/sign.txt", old_string: "closed", new_string: "open" });
  expect(edit.what).toBe("Writing a file: sign.txt");
  expect(exactly(edit)).toEqual([
    ["The file", "/a/sign.txt"],
    ["What it takes out", "closed"],
    ["What it puts in", "open"],
  ]);
  expect(exactly(action("write", { file_path: "/a/b", content: "all" })).at(-1)).toEqual(["What it puts in", "all"]);
});

test("another tool and all that it gets are said as people write, and nothing is left out", () => {
  const mail = action("My mail · send__newMessage", {
    sendTo: "sam@example.com",
    is_html: false,
    sandbox_permissions: "danger-full-access",
  });
  expect(mail.what).toBe("Using My mail · send new message");
  expect(exactly(mail)).toEqual([
    ["What it would use", "send to: sam@example.com\nis html: false\nsandbox permissions: danger-full-access"],
  ]);
  // It can mean anything by what dsh's own tools ask for more reach with.
  expect(mail.risk).toContain("can't tell");
});

test("what isn't in the form that dsh's tools have it shows as it is", () => {
  expect(exactly(action("bash", { command: ["rm", "-r"] }))).toEqual([["What it would use", 'command: ["rm","-r"]']]);
  expect(exactly(action("bash", "no JSON"))).toEqual([["What it would use", "no JSON"]]);
  expect(action("bash", "[1]").details).toBe("bash\n[1]");
});
