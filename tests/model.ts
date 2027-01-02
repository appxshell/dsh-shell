// A model for several agents at once. Upstream's follows one script, whoever asks; here each agent has its own, so that
// it doesn't matter who asks first. Every answer is still upstream's, made by a server that knows only that answer.
//
// The scripts come as JSON in the first argument. The first line of the output says where the model answers.

import { type MockLlmServerOptions, startMockLlmServer } from "@deepseek-ai/dsh-llm-mock-server";

interface Script {
  /** Words in the instructions of the agent that follows it. */
  who: string;
  /** The tools it has to be offered, in the order of the alphabet. Any, when left out. */
  tools?: string[];
  steps: Step[];
}

interface Step {
  /** Words that the agent has to have seen. Until then it says that it waits, which ends its turn. */
  after?: string;
  /** In what a tool is called with, `<Title>` stands for the id of the Space with that title, as the agent was told it. */
  answer: MockLlmServerOptions;
}

interface Request {
  system: unknown;
  messages: unknown;
  tools?: { name: string }[];
}

const WAITING: MockLlmServerOptions = { sequence: ["success"], successText: "Under way" };

/** The ids that only the agents know, put where a script leaves room for them. */
function withIds(answer: MockLlmServerOptions, seen: string): MockLlmServerOptions {
  if (answer.toolArguments === undefined) return answer;
  const toolArguments = answer.toolArguments.replaceAll(/<([^<>]+)>/g, (all, title: string) => {
    const [, id] = seen.split(`- \\"${title}\\": `);
    return /^[\w-]+/.exec(id ?? "")?.[0] ?? all;
  });
  return { ...answer, toolArguments };
}

function passOn({ body }: Response, ended: () => Promise<void>): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(passed) {
      try {
        for await (const chunk of body ?? []) passed.enqueue(chunk);
        passed.close();
      } catch (error) {
        passed.error(error);
      }
      await ended();
    },
  });
}

/** The only key that the list of models is given for. `lab.rs` has it too. */
const GOOD_KEY = "sk-made-up-and-good";

const scripts = JSON.parse(process.argv[2] ?? "[]") as Script[];
let calls = 0;

const { port } = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    if (request.method === "GET" && new URL(request.url).pathname.endsWith("/models")) {
      const good = request.headers.get("authorization") === `Bearer ${GOOD_KEY}`;
      return good ? Response.json({ data: [{ id: "deepseek-flash" }] }) : new Response("", { status: 401 });
    }
    const body = await request.text();
    const { system, messages, tools } = JSON.parse(body) as Request;
    const script = scripts.find(({ who }) => JSON.stringify(system).includes(who));
    if (script === undefined) return new Response("no script for this agent", { status: 400 });

    const offered = (tools ?? [])
      .map((tool) => tool.name)
      .toSorted()
      .join(" ");
    if (script.tools !== undefined && offered !== script.tools.join(" ")) {
      console.error(`"${script.who}" is offered: ${offered}`);
      return new Response("other tools than the script says", { status: 400 });
    }

    const [next] = script.steps;
    const seen = JSON.stringify(messages);
    const ready = next !== undefined && (next.after === undefined || seen.includes(next.after));
    if (ready) script.steps.shift();
    const options = { chunkDelayMs: 0, ...(ready ? withIds(next.answer, seen) : WAITING) };
    const server = await startMockLlmServer(options);
    const { pathname } = new URL(request.url);
    const answer = await fetch(server.baseURL + pathname, { method: "POST", headers: request.headers, body });
    const { status } = answer;
    const headers = { "content-type": answer.headers.get("content-type") ?? "" };
    if (options.toolName === undefined) {
      // What is said comes as upstream says it, also when it breaks off in the middle.
      return new Response(
        passOn(answer, () => server.close()),
        { status, headers },
      );
    }
    // Upstream's calls all have the same id, and a conversation can't have two of one.
    calls += 1;
    const text = (await answer.text()).replaceAll("mock-call-1", `call-${calls}`);
    await server.close();
    return new Response(text, { status, headers });
  },
});

process.stdout.write(`${JSON.stringify({ baseURL: `http://127.0.0.1:${port}/v1` })}\n`);
