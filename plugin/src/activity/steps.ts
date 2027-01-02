// What the use of a tool comes to for the person, as a `Step`. An agent's log has what the model called; here is what that
// was, in the terms that the app has words for.

import { type Step, Step_Kind as Kind } from "@appxshell/dsh-protocol/dsh";

import { SEND_TO_SPACE } from "../delivery/tool.ts";
import { botCalled, botName, botOn } from "../roster/bots.ts";
import { cut } from "../tasks/index.ts";
import { argumentsOf } from "../timeline/messages.ts";

export interface Call {
  name: string;
  /** JSON, as the model wrote it. */
  arguments: string;
}

/** What a step is about, whoever it is done by and whenever. */
export type What = Pick<Step, "kind" | "about" | "whom">;

/** What ids stand for in a Space. */
export interface Names {
  /** What the person calls another Space. Empty when it has no title. */
  space: (id: string) => string;
  /** What they call an MCP server of this Space, or a skill. */
  server: (id: string) => string;
  skill: (id: string) => string;
}

/** A line on a phone, and a little more. */
const LONGEST = 200;

/** By these an agent only looks at how its own work stands. */
const BOOKKEEPING = new Set(["list_agents", "wait_agent", "team_task_get", "team_task_list"]);

/** Nothing for a tool that only looks at how the work stands. */
export function whatOf(call: Call, names: Names): What | undefined {
  if (BOOKKEEPING.has(call.name)) return undefined;
  const given = argumentsOf(call);
  const text = (field: string) => (typeof given[field] === "string" ? given[field] : "");
  const what = (kind: Kind, about = "", whom = ""): What => ({ kind, about: short(about), whom: short(whom) });
  switch (call.name) {
    case "web_search":
      return what(Kind.SEARCHED_WEB, listOf(given["queries"]).join(" · ") || text("query"));
    case "web_fetch":
      return what(Kind.READ_PAGE, addressOf(text("url")));
    case "read":
    case "read_image":
      return what(Kind.READ_FILE, fileIn(text("file_path")));
    case "glob":
    case "grep":
      return what(Kind.SEARCHED_FILES, text("pattern"));
    case "write":
    case "edit":
      return what(Kind.WROTE_FILE, fileIn(text("file_path")));
    case "bash":
    case "pwsh":
      return what(Kind.RAN_COMMAND, text("description") || text("command"));
    case "skill":
      return what(Kind.USED_SKILL, names.skill(text("name")));
    case "team_task_create":
      return what(Kind.PLANNED, text("subject"));
    case "team_task_update":
      return what(Kind.PLANNED);
    case "subagent":
      return what(Kind.HANDED_WORK, text("description"), botIn(text("agent_preset"), text("name")));
    case "send_message":
      return what(Kind.HANDED_WORK, text("message"), botIn("", text("agent")));
    case "interrupt_agent":
      return what(Kind.STOPPED_WORK, "", botIn("", text("agent")));
    case SEND_TO_SPACE:
      return what(Kind.WROTE_TO_SPACE, text("message"), names.space(text("space")));
    case "ask_user_question":
      return what(Kind.ASKED, listOf(given["questions"], "question")[0]);
    case "present":
      return what(Kind.HANDED_OVER, listOf(given["files"], "path").map(fileIn).join(" · "));
    default: {
      const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(call.name) ?? [];
      if (server === undefined) return what(Kind.UNSPECIFIED, "", call.name);
      return what(Kind.USED_TOOL, tool, names.server(server));
    }
  }
}

/** What a Bot is called that the lead named by its preset, or by the name that it was started under. */
function botIn(preset: string, name: string): string {
  const bot = botOn(preset) ?? botCalled(name);
  return bot === undefined ? name : botName(bot);
}

/** What comes after the path can hold what the person types or signs in with, and says nothing to them. */
function addressOf(text: string): string {
  const url = URL.parse(text);
  if (url === null) return "";
  return url.host + (url.pathname === "/" ? "" : url.pathname);
}

/** The person knows a file by its name. Its path can be of either system. */
const fileIn = (path: string): string => path.split(/[/\\]/).at(-1) ?? "";

/** The texts in a list, or in this field of each thing in it. */
function listOf(list: unknown, field?: string): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((one: unknown) => (field === undefined ? one : (one as Record<string, unknown> | null)?.[field]))
    .filter((one) => typeof one === "string");
}

export const short = (text: string): string => cut(text.replaceAll(/\s+/g, " ").trim(), LONGEST);
