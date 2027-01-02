// A model for several agents at once. Upstream's follows one script, whoever asks; here each agent has its own, so that
// it doesn't matter who asks first. Every answer is still upstream's, made by a server that knows only that answer.
//
// The scripts come as JSON in the first argument. The first line of the output says where the model answers.

import { type MockLlmServerOptions, startMockLlmServer } from "@deepseek-ai/dsh-llm-mock-server";

interface Script {
  /** Words in the instructions of the agent that follows it. */
  who: string;
  steps: Step[];
}

interface Step {
  /** Words that the agent has to have seen. Until then it says that it waits, which ends its turn. */
  after?: string;
  answer: MockLlmServerOptions;
}

const WAITING: MockLlmServerOptions = { sequence: ["success"], successText: "Under way" };

const scripts = JSON.parse(process.argv[2] ?? "[]") as Script[];
let calls = 0;

const { port } = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const body = await request.text();
    const { system, messages } = JSON.parse(body) as { system: unknown; messages: unknown };
    const script = scripts.find(({ who }) => JSON.stringify(system).includes(who));
    if (script === undefined) return new Response("no script for this agent", { status: 400 });

    const [next] = script.steps;
    const ready = next !== undefined && (next.after === undefined || JSON.stringify(messages).includes(next.after));
    if (ready) script.steps.shift();
    const server = await startMockLlmServer({ chunkDelayMs: 0, ...(ready ? next.answer : WAITING) });
    try {
      const { pathname } = new URL(request.url);
      const answer = await fetch(server.baseURL + pathname, { method: "POST", headers: request.headers, body });
      // Upstream's calls all have the same id, and a conversation can't have two of one.
      calls += 1;
      const text = (await answer.text()).replaceAll("mock-call-1", `call-${calls}`);
      return new Response(text, {
        status: answer.status,
        headers: { "content-type": answer.headers.get("content-type") ?? "" },
      });
    } finally {
      await server.close();
    }
  },
});

process.stdout.write(`${JSON.stringify({ baseURL: `http://127.0.0.1:${port}/v1` })}\n`);
