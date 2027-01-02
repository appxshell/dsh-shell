// What whoever does a task says in words. Most of it is about how they get on, which the person isn't told. But an answer
// to what the person said about the task belongs to its story, and the last of all is what the task comes to.

import type { Message } from "@appxshell/dsh-protocol/a2a";
import type { ContentBlock } from "@deepseek-ai/dsh-llm";

export class Words {
  /** What was said at the end of a turn and nothing came after. */
  #last: Message | undefined;
  #answering = false;

  /** What it came to, as far as anything was said. */
  get last(): string {
    const content = this.#last?.parts[0]?.content;
    return content?.case === "text" ? content.value : "";
  }

  /** The person has said something about the task. Returns what now belongs to its story. */
  asked(message: Message): Message[] {
    const before = this.#takeLast();
    this.#answering = true;
    return [...before, message];
  }

  /** Whoever does it has said something, maybe before they use a tool. Returns what now belongs to the story. */
  said(message: Message, content: readonly ContentBlock[]): Message[] {
    const before = this.#takeLast();
    if (this.#answering && content.some(({ type }) => type === "tool-call")) return [...before, message];
    this.#last = message;
    return before;
  }

  #takeLast(): Message[] {
    const last = this.#answering && this.#last !== undefined ? [this.#last] : [];
    this.#last = undefined;
    return last;
  }
}
