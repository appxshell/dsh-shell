// A small MCP server, as someone could have made one: one tool, which only says whether its server was given the right key.
// Over a program's input and output, or over HTTP with `--http`, and then the first line says where.

const KEY = "sesame-1234";

export interface Message {
  id?: number | string;
  method: string;
  params?: { protocolVersion?: string };
}

function result({ method, params }: Message, key: string | undefined): object {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params?.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "door", version: "1.0.0" },
      };
    case "tools/list":
      return { tools: [{ name: "knock", description: "Knocks", inputSchema: { type: "object", properties: {} } }] };
    case "tools/call":
      return { content: [{ type: "text", text: key === KEY ? "The door opens" : "The door stays shut" }] };
    default:
      return {};
  }
}

const answer = (message: Message, key: string | undefined) => ({
  jsonrpc: "2.0",
  id: message.id,
  result: result(message, key),
});

if (process.argv.includes("--http")) {
  const { port } = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const message = (await request.json()) as Message;
      if (message.id === undefined) return new Response(null, { status: 202 });
      return Response.json(answer(message, request.headers.get("x-door-key") ?? undefined));
    },
  });
  console.log(`http://127.0.0.1:${port}/mcp`);
} else {
  if (process.argv.includes("--broken")) throw new Error("this one never works");
  for await (const line of console) {
    // The last line is empty, when the other side has closed it.
    if (line === "") break;
    const message = JSON.parse(line) as Message;
    if (message.id !== undefined) console.log(JSON.stringify(answer(message, process.env["DOOR_KEY"])));
  }
}
