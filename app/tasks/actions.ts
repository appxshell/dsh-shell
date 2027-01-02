// What an action comes to for the person who has to allow it, in words that they know. What a tool is called and how it
// takes what it is given is among the details.

import type { JsonValue } from "@bufbuild/protobuf";
import { t } from "nsh/i18n";

import type { Asked } from "./decisions";

export interface Action {
  /** What it does. */
  what: string;
  /** Why it is needed. Empty when nobody says. */
  why: string;
  /** What it could do to the person's things. */
  risk: string;
  /** What exactly it would do it with, never cut short: who allows it must be able to see all of it. */
  exactly: Part[];
  /** All that the tool would be run with, as it gets it. */
  details: string;
}

interface Part {
  title: string;
  text: string;
  /** Too long to be in the way, as a rule. */
  long?: boolean;
}

/** By dsh's names. An MCP server's tools have that of the server in front. */
const SHELLS = new Set(["bash", "pwsh"]);
const READERS = new Set(["read", "read_image"]);
const FINDERS = new Set(["glob", "grep"]);
const WRITERS = new Set(["write", "edit"]);

export function actionOf(asked: Asked): Action {
  const { tool, toolInput, text } = asked;
  const input = fieldsOf(toolInput);
  const field = (name: string) => (typeof input?.[name] === "string" ? input[name] : "");
  // Of an MCP server's tool, what the person calls the server is in front.
  const [own = "", server] = tool.split(" · ").toReversed();
  // Dsh's own tools have it when they want to reach further than they may. Another can mean something else by it.
  const reach = server === undefined ? field("sandbox_permissions") : "";
  const why = reach === "" ? text : field("justification") || text;
  const lines = Object.entries(input ?? {}).map(([name, value]) => `${name}: ${inText(value)}`);
  // dsh puts more around the reason: the other computer, when a command isn't for its own.
  if (why !== text) lines.push(`reason: ${text}`);
  const details = [tool, ...(input === undefined ? [toolInput] : lines)].join("\n");
  const part = (title: string, name: string, long = false): Part => ({ title, text: field(name), long });

  const shown = ((): Omit<Action, "why" | "details"> => {
    if (SHELLS.has(tool) && field("command") !== "") {
      return {
        what: field("description") || t("steps.to_do.ran_command"),
        risk: riskOf(reach),
        exactly: [part(t("decide.command"), "command")],
      };
    }
    if (READERS.has(tool)) {
      return {
        what: about(t("steps.to_do.read_file"), nameIn(field("file_path"))),
        risk: t("decide.risk.look"),
        exactly: [part(t("decide.file"), "file_path")],
      };
    }
    if (FINDERS.has(tool)) {
      return {
        what: about(t("steps.to_do.searched_files"), field("pattern")),
        risk: t("decide.risk.look"),
        exactly: [part(t("decide.folder"), "path")],
      };
    }
    if (WRITERS.has(tool)) {
      return {
        what: about(t("steps.to_do.wrote_file"), nameIn(field("file_path"))),
        risk: t("decide.risk.file"),
        exactly: [
          part(t("decide.file"), "file_path"),
          part(t("decide.takes_out"), "old_string", true),
          part(t("decide.puts_in"), tool === "edit" ? "new_string" : "content", true),
        ],
      };
    }
    const given = Object.entries(input ?? {}).map(([key, value]) => `${inWords(key)}: ${inText(value)}`);
    return {
      what: t("steps.to_do.used", { whom: server === undefined ? inWords(own) : `${server} · ${inWords(own)}` }),
      risk: riskOf(reach),
      exactly: [{ title: t("decide.with"), text: input === undefined ? toolInput : given.join("\n") }],
    };
  })();
  return { ...shown, exactly: shown.exactly.filter((one) => one.text !== ""), why, details };
}

function riskOf(reach: string): string {
  if (reach === "danger-full-access") return t("decide.risk.everything");
  if (reach === "workspace-write") return t("decide.risk.folders");
  return t("decide.risk.unknown");
}

const about = (what: string, whom: string) => (whom === "" ? what : t("steps.about", { what, about: whom }));

/** A path can be of either system. */
const nameIn = (path: string) => path.split(/[/\\]/).at(-1) ?? "";

/** A name as programs write them, as people do: `find__route` and `findRoute` are both "find route". */
const inWords = (name: string) =>
  name
    .replaceAll(/[_\s]+/g, " ")
    .replaceAll(/(\p{Ll})(\p{Lu})/gu, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`)
    .trim();

const inText = (value: JsonValue) => (typeof value === "string" ? value : JSON.stringify(value));

function fieldsOf(json: string): Record<string, JsonValue> | undefined {
  try {
    const input = JSON.parse(json) as JsonValue;
    return typeof input === "object" && input !== null && !Array.isArray(input) ? input : undefined;
  } catch {
    return undefined;
  }
}
