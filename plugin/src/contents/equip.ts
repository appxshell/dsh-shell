// Gives the agents that work in a Space what the person has put into it, as plugins of upstream's on each of them alone: the
// lead and its members have it, and nobody else. Before a tool of an MCP server runs, the person is asked, unless they have
// said that the server only looks things up. dsh itself would run it.

import type { Skill } from "@appxshell/dsh-protocol/dsh";
import type { Component, Context, Fiber } from "@deepseek-ai/cordis";
import type { Agent, AgentRegistry } from "@deepseek-ai/dsh-agent";
import type { ConfigInput } from "@deepseek-ai/dsh-mcp-client";
import type { SkillRegistry } from "@deepseek-ai/dsh-skill";

import type { Contents } from "./index.ts";

/** The services of dsh that `equip` uses. */
export const inject = ["agents", "loader"];

/** Nobody waits longer for a server. Its tools come when it does. */
const WAITS = 10_000;

/** What a member hears in place of the person's answer. dsh lets only leads ask. */
const NOT_A_MEMBER =
  "The person has to allow this first, and only the Bot that leads this Space can ask them. Say in your result what you would have used it for.";

/** Returns what brings a change in a Space to the agents that are at work there. */
export function equip(ctx: Context, contents: Contents): (spaceId: string) => Promise<void> {
  const agents: AgentRegistry = ctx.agents;
  /** What each agent has, by what it was made from. */
  const given = new WeakMap<Agent, Map<string, Fiber>>();
  /** One after another for each agent. */
  const last = new WeakMap<Agent, Promise<void>>();

  async function bring(agent: Agent): Promise<void> {
    const { contents: now, configs } = contents.of(spaceOf(agent));
    const has = given.get(agent) ?? new Map<string, Fiber>();
    given.set(agent, has);
    // Loaded beforehand: awaiting a plugin that has started gives something else than what stops it.
    const wanted = new Map<string, () => Fiber>();
    for (const config of Object.values(configs)) {
      // eslint-disable-next-line no-await-in-loop -- the same one each time
      const client = await load<ConfigInput>("dsh-mcp-client");
      wanted.set(JSON.stringify(config), () => agent.ctx.use(client, config));
    }
    const { skills } = now;
    if (skills.length > 0) {
      const [registry, tool] = await Promise.all([load("dsh-skill"), load("dsh-tool-skill")]);
      // A registry of their own: dsh's has skills for work on code, which other plugins bring.
      const own = agent.ctx.isolate("skills");
      wanted.set(JSON.stringify(skills), () => own.use(withSkills(skills, registry, tool)));
    }

    for (const [key, fiber] of has) {
      if (wanted.has(key)) continue;
      has.delete(key);
      // eslint-disable-next-line no-await-in-loop -- the name of a server is free again only then
      await fiber.dispose();
    }
    const starting = [...wanted].filter(([key]) => !has.has(key));
    await Promise.all(
      starting.map(async ([key, start]) => {
        const fiber = start();
        has.set(key, fiber);
        const settled = await fiber.settle();
        if ("reason" in settled)
          ctx.logger.error("Something in this Space can't be given to its agents", settled.reason);
      }),
    );
  }

  function update(agent: Agent): Promise<void> {
    const before = last.get(agent) ?? Promise.resolve();
    const done = before
      .then(() => (agents.get(agent.id) === agent ? bring(agent) : undefined))
      .catch((error: unknown) => ctx.logger.error("What is in this Space can't be given to its agents", error));
    last.set(agent, done);
    return done;
  }

  /** A plugin of the dsh that we are in, as it loads those that a preset names. */
  async function load<Config>(name: string): Promise<Component.Object<Config>> {
    return ctx.loader.unwrapExports(await ctx.loader.import(`@deepseek-ai/${name}`)) as Component.Object<Config>;
  }

  async function updateAll(those: Agent[]): Promise<void> {
    await Promise.race([Promise.all(those.map(update)), new Promise((resolve) => setTimeout(resolve, WAITS).unref())]);
  }

  // dsh waits for this before the agent's first turn.
  ctx.on("agent/created", async ({ agent }: { agent: Agent }): Promise<undefined> => {
    await updateAll([agent]);
  });
  ctx.on("tools/pre-execute", async (call, next) => {
    const decision = await next();
    const { agent, name } = call;
    if (decision.kind !== "allow" || agent === undefined) return decision;
    const { mcpServers } = contents.of(spaceOf(agent)).contents;
    const server = mcpServers.find(({ id }) => name.startsWith(`mcp__${id}__`));
    if (server === undefined || server.onlyReads) return decision;
    return isMember(agent) ? { kind: "deny", reason: NOT_A_MEMBER } : { kind: "ask", reason: server.title };
  });

  // Those that dsh has started before us.
  void updateAll(agents.list());
  return (spaceId) => updateAll(agents.list().filter((agent) => spaceOf(agent) === spaceId));
}

const isMember = ({ session }: Agent) => session.header.origin === "subagent";

/** The id of the Space that an agent works in, if it is in one that can have anything. */
function spaceOf(agent: Agent): string {
  const { id, header } = agent.session;
  return (isMember(agent) ? header.parentSession : undefined) ?? id;
}

function withSkills(skills: Skill[], registry: Component.Object, tool: Component.Object): Component.Object {
  return {
    name: "dsh-shell:skills",
    async apply(ctx) {
      await ctx.use(registry);
      const own = ctx.get("skills") as SkillRegistry;
      for (const { id, title, description, instructions: content } of skills) {
        own.register({ name: id, description: `${title}: ${description}`, content, source: "custom" });
      }
      await ctx.use(tool);
    },
  };
}
