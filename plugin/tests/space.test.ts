// How the Bots are put together, and how an agent is told whether it leads. What happens in a Space is walked in
// `tests/space.rs`.

import { expect, test } from "bun:test";

import { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import * as Leading from "../src/leading/index.ts";
import { BOTS } from "../src/roster/bots.ts";
import * as Roster from "../src/roster/index.ts";
import { SUPERAGENT_PRESET } from "../src/spaces/index.ts";

/** Every preset that a dsh with our plugin offers. */
async function offered(): Promise<Map<string, PresetDefinition>> {
  const presets = new Map<string, PresetDefinition>();
  const context = new Context();
  const register = (preset: PresetDefinition) => {
    presets.set(preset.id, preset);
    return Promise.resolve(() => Promise.resolve());
  };
  context.provide("agentPresets", { register });
  await context.use(Roster);
  return presets;
}

function config(preset: PresetDefinition | undefined, id: string): Record<string, unknown> {
  return preset?.plugins.find((plugin) => plugin.id === id)?.config as Record<string, unknown>;
}

test("every Bot can lead the others, and is told who they are", async () => {
  const presets = await offered();
  const bots = [...presets.keys()].filter((id) => id.startsWith("dsh-shell-bot-"));
  expect(bots).toHaveLength(Object.keys(BOTS).length);
  for (const id of bots) {
    const { agentPreset, allowedAgentPresets } = config(presets.get(id), "members");
    const others = bots.filter((other) => other !== id);
    expect(allowedAgentPresets).toEqual(others);
    expect(others).toContain(agentPreset as string);
    const { lead, member, board } = config(presets.get(id), "leading");
    for (const other of others) expect(lead).toContain(`"${other}"`);
    expect(member).not.toContain("dsh-shell-bot-");
    expect(board).toBe(true);
  }
  expect(config(presets.get(SUPERAGENT_PRESET), "leading")["board"]).toBe(false);
});

test("Spaces from before every Bot could lead go on with the General Bot, and no new one starts like them", async () => {
  const presets = await offered();
  const former = presets.get("dsh-shell-space");
  expect(former?.availability).toBe("hidden");
  expect(former?.plugins).toEqual(presets.get("dsh-shell-bot-general")!.plugins);
});

test("dsh fills in double braces, so instructions have them only where it reads how to lead", async () => {
  for (const preset of (await offered()).values()) {
    const braces = String(config(preset, "persona")["prefix"]).match(/\{\{.*?\}\}/g);
    expect(braces).toEqual([`{{${Leading.ROLE}}}`]);
  }
});

test.each([
  ["a Space's own", undefined, "HOW TO LEAD", [["schedule_list"]], [["session-1", true]]],
  ["a member's", "subagent", "HOW TO WORK", [["subagent", "present"]], []],
] as const)("%s agent is told what it is", async (_, origin, role, denied, teams) => {
  const context = new Context();
  const variables = new Map<string, (context: unknown) => string>();
  const teamModes: unknown[] = [];
  context.provide("systemPrompt", { variable: (id: string, text: () => string) => variables.set(id, text) });
  context.provide("tools", {});
  context.provide("agentTeams", {
    setEnabled: ({ id }: { id: string }, on: boolean) => (teamModes.push([id, on]), Promise.resolve()),
  });
  await context.use(Leading, { lead: "HOW TO LEAD", member: "HOW TO WORK", board: true });

  const restrictions: string[][] = [];
  const own = {
    tools: { restrict: ({ deny }: { deny: string[] }) => restrictions.push(deny) },
    systemPrompt: { context: () => undefined },
  };
  const agent = { id: "session-1", ctx: own, session: { header: { origin } } };
  const emit = (event: string, payload: unknown) =>
    (context.emit as (event: string, payload: unknown) => void)(event, payload);
  emit("agent/created", { agent });
  emit("agent/status", { agent, status: "idle" });
  expect(teamModes).toEqual([]);
  emit("agent/status", { agent, status: "running" });

  expect(variables.get(Leading.ROLE)?.({ agent })).toBe(role);
  expect(restrictions).toEqual(denied.map((tools) => expect.arrayContaining([...tools]) as string[]));
  expect(teamModes).toEqual(teams.map((team) => [...team]));
});
