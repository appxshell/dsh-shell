// How a Space's lead is put together, and when it gets its task board. What happens in a Space is walked in
// `server/tests/server/space.rs`.

import { expect, test } from "bun:test";

import { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import * as TeamMode from "../src/members/team-mode.ts";
import { SPACE } from "../src/rooms/spaces.ts";
import * as Roster from "../src/roster/index.ts";

/** Every preset that a dsh with our plugin offers. */
async function offered(): Promise<Map<string, PresetDefinition>> {
  const presets = new Map<string, PresetDefinition>();
  const context = new Context();
  const register = (preset: PresetDefinition) => {
    presets.set(preset.id, preset);
    return Promise.resolve(() => Promise.resolve());
  };
  context.provide("agentPresets", { register });
  await context.plugin(Roster);
  return presets;
}

function config(preset: PresetDefinition | undefined, id: string): Record<string, unknown> {
  return preset?.plugins.find((plugin) => plugin.id === id)?.config as Record<string, unknown>;
}

test("a lead can start the members of its Space and no one else, and is told who they are", async () => {
  const presets = await offered();
  const lead = presets.get(SPACE.preset);
  const { agentPreset, allowedAgentPresets } = config(lead, "members");
  expect(allowedAgentPresets).toEqual(["dsh-shell-bot-researcher", "dsh-shell-bot-writer"]);
  expect(allowedAgentPresets).toContain(agentPreset);

  const instructions = config(lead, "persona")["prefix"];
  for (const preset of allowedAgentPresets as string[]) {
    expect(presets.has(preset)).toBe(true);
    expect(instructions).toContain(`"${preset}"`);
  }
});

test("only a lead asks the person and starts others", async () => {
  const presets = await offered();
  const leading = new Set(["ask", "members", "messages", "team-mode"]);
  for (const [id, { plugins }] of presets) {
    if (!id.startsWith("dsh-shell-bot-")) continue;
    expect(plugins.filter((plugin) => leading.has(plugin.id ?? ""))).toEqual([]);
  }
});

test("dsh fills in double braces, so no instructions have any", async () => {
  for (const preset of (await offered()).values()) expect(config(preset, "persona")["prefix"]).not.toContain("{{");
});

test.each([
  ["a Space that starts a turn", "running", undefined, ["space-1"]],
  ["a Space at rest", "idle", undefined, []],
  ["a member", "running", "subagent", []],
] as const)("%s", async (_, status, origin, enabled) => {
  const on: string[] = [];
  const context = new Context();
  context.provide("agentTeams", { setEnabled: ({ id }: { id: string }) => (on.push(id), Promise.resolve()) });
  await context.plugin(TeamMode);
  const agent = { id: "space-1", session: { header: { origin } } };
  (context.emit as (event: string, payload: unknown) => void)("agent/status", { agent, status });
  expect(on).toEqual([...enabled]);
});
