// What upstream tells a lead when a schedule is due. Its message has the instructions among words of its own, and a notice of
// a change has the same source.

import type { UserMessage } from "@deepseek-ai/dsh-llm";

/** What was due at once. */
export interface Due {
  ids: string[];
  /** The instructions, as the person knows them. */
  text: string;
}

interface Reminder {
  schedule_id: string;
  reminder_prompt: string;
}

/** What the lead was told to do on time with this message, if that is what it is. */
export function dueIn({ source, content }: UserMessage): Due | undefined {
  // Upstream's type for messages doesn't know of it.
  const kind: string = source.kind;
  if (kind !== "schedule") return undefined;
  const [block] = content;
  const text = block?.type === "text" ? block.text : "";
  /** What upstream has written as JSON after this name, on a line of its own. */
  const field = (name: string) => text.split("\n").find((line) => line.startsWith(`${name}: `));
  const read = (line: string): unknown => JSON.parse(line.slice(line.indexOf(":") + 1));
  const [several, id, prompt] = [field("reminders_json"), field("schedule_id_json"), field("reminder_prompt_json")];
  if (several !== undefined) {
    const reminders = read(several) as Reminder[];
    return {
      ids: reminders.map(({ schedule_id }) => schedule_id),
      text: reminders.map(({ reminder_prompt }) => reminder_prompt).join("\n\n"),
    };
  }
  if (id === undefined || prompt === undefined) return undefined;
  return { ids: [read(id) as string], text: read(prompt) as string };
}
