// How the Bots are put together, and how an agent is told whether it leads. What happens in a Space is walked in
// `tests/space.rs`.

import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";

import { Context } from "@deepseek-ai/cordis";
import type { PresetDefinition } from "@deepseek-ai/dsh-agent-preset-registry";

import * as Leading from "../src/leading/index.ts";
import { botIds, botName, botOn, presetOf } from "../src/roster/bots.ts";
import * as Roster from "../src/roster/index.ts";
import { offerBots, SERVICE, WHO } from "../src/roster/tools.ts";
import { SUPERAGENT_PRESET } from "../src/spaces/index.ts";

/** Dsh's storage, with nothing in it but these Bots of the person's. */
function storage(bots: [string, object][] = []) {
  const kept = new Map(bots);
  const table = { entries: () => kept.entries(), put: (id: string, bot: object) => Promise.resolve(kept.set(id, bot)) };
  return { open: () => Promise.resolve({ table: () => table, close: () => Promise.resolve() }) };
}

/** Every preset that a dsh with our plugin offers, and who tells its leads of the Bots. */
async function offered(bots?: [string, object][]) {
  const presets = new Map<string, PresetDefinition>();
  const context = new Context();
  const register = (preset: PresetDefinition) => {
    presets.set(preset.id, preset);
    return Promise.resolve(() => Promise.resolve());
  };
  context.provide("agentPresets", { register });
  context.provide("storageDomain", storage(bots));
  await context.use(Roster);
  return { presets, context, roster: context.get(SERVICE)! };
}

function config(preset: PresetDefinition | undefined, id: string): Record<string, unknown> {
  return preset?.plugins.find((plugin) => plugin.id === id)?.config as Record<string, unknown>;
}

test("every Bot can lead the others, and is told who they are", async () => {
  const { presets, roster } = await offered();
  expect([...presets.keys()].filter((id) => id.startsWith("dsh-shell-bot-"))).toEqual(botIds().map(presetOf));
  for (const id of botIds()) {
    const others = botIds().filter((other) => other !== id);
    expect(roster.presetsFor(id)).toEqual(others.map(presetOf));
    for (const other of others) expect(roster.introducedTo(id)).toContain(`"${presetOf(other)}"`);
    expect(roster.introducedTo(id)).not.toContain(`"${presetOf(id)}"`);
    const { bot, member, board } = config(presets.get(presetOf(id)), "leading");
    expect(bot).toBe(id);
    expect(member).not.toContain("dsh-shell-bot-");
    expect(board).toBe(true);
  }
  expect(config(presets.get(SUPERAGENT_PRESET), "leading")["board"]).toBe(false);
});

test("Spaces from before every Bot could lead go on with the General Bot, and no new one starts like them", async () => {
  const { presets } = await offered();
  const former = presets.get("dsh-shell-space");
  expect(former?.availability).toBe("hidden");
  expect(former?.plugins).toEqual(presets.get("dsh-shell-bot-general")!.plugins);
});

test("dsh fills in double braces, so instructions have them only where it reads how to lead", async () => {
  const { presets } = await offered([[OWN, { ...COOK, name: "Chef", instructions: "Write {{cups}} for cups" }]]);
  for (const preset of presets.values()) {
    const braces = String(config(preset, "persona")["prefix"]).match(/\{\{.*?\}\}/g);
    const filledIn = preset.id === presetOf(OWN) ? [WHO, Leading.ROLE] : [Leading.ROLE];
    expect(braces?.map(String)).toEqual(filledIn.map((id) => `{{${id}}}`));
  }
});

const OWN = "bot0123abcd";
const COOK = { name: "Cook", covers: "what to eat", examples: ["A dinner for two"], instructions: "", archived: false };

test("a Bot of the person's is one like the others from when it is saved until it is put away", async () => {
  const { presets, roster } = await offered();
  const told: string[][] = [];
  roster.changes.on("change", ({ bots }) => told.push(bots.map(({ card }) => card!.name)));

  const draft = roster.draft({ ...COOK, name: " Cook\n", examples: ["", "A dinner for two"] });
  expect(draft).toMatchObject({ name: "Cook", covers: "what to eat", examples: ["A dinner for two"] });
  expect(botIds()).not.toContain(draft.botId);
  const cook = await roster.save(draft);
  expect(cook).toMatchObject({ id: draft.botId, builtIn: false, archived: false });
  expect(presets.get(presetOf(cook.id))?.name).toBe("Cook");
  expect(roster.introducedTo(undefined)).toContain("- Cook: what to eat.");

  // Its instructions are read anew before each turn.
  const changed = { ...draft, covers: "food", instructions: "No meat" };
  expect(await roster.save(changed)).toMatchObject({ instructions: "No meat" });
  expect(roster.instructionsOf(cook.id)).toMatch(/You are Cook.*food.*No meat/s);

  expect(await roster.archive(cook.id, true)).toMatchObject({ archived: true });
  expect(roster.presetsFor("general")).not.toContain(presetOf(cook.id));
  expect(roster.introducedTo("general")).not.toContain("Cook");
  // Where it is at work, it goes on by its name.
  expect(botOn(presetOf(cook.id))).toBe(cook.id);
  expect(botName(cook.id)).toBe("Cook");
  expect(await roster.archive(cook.id, false)).toMatchObject({ archived: false });
  expect(told).toHaveLength(4);
  expect(told.at(-1)).toEqual(expect.arrayContaining(["General Bot", "Cook"]) as string[]);
  await roster.archive(cook.id, true);
});

test("dsh has the person's Bots again after a start", async () => {
  const { presets, roster } = await offered([[OWN, { ...COOK, archived: true }]]);
  expect(presets.get(presetOf(OWN))).toMatchObject({ name: "Cook", availability: "hidden" });
  expect(roster.all().bots.find(({ id }) => id === OWN)).toMatchObject({ archived: true });
});

test("a Bot that can't be is refused", async () => {
  const { roster } = await offered();
  const draft = { ...roster.draft(COOK), botId: "" };
  for (const wrong of [
    { name: " " },
    { name: "x".repeat(41) },
    { name: "General Bot" },
    { covers: "" },
    { covers: "x".repeat(201) },
    { examples: Array.from({ length: 6 }, (_, at) => `Example ${at}`) },
    { instructions: "x".repeat(8001) },
    { botId: "general" },
    { botId: "bot-1" },
  ]) {
    // eslint-disable-next-line no-await-in-loop -- each by itself
    await expect(roster.save({ ...draft, ...wrong })).rejects.toThrow();
  }
  await expect(roster.archive("general", true)).rejects.toThrow();
  await expect(roster.archive("bot00000000", true)).rejects.toThrow();

  // One that was put away when another took its name.
  const first = await roster.save(draft);
  await roster.archive(first.id, true);
  const second = await roster.save(draft);
  await expect(roster.archive(first.id, false)).rejects.toThrow();
  await roster.archive(second.id, true);
});

test("who leads gets the tool for the Bots anew when there are others", async () => {
  const { context, roster } = await offered();
  const mounted: string[][] = [];
  const tool = {
    name: "subagent",
    apply: (_: Context, { allowedAgentPresets }: { allowedAgentPresets: string[] }) => {
      mounted.push(allowedAgentPresets);
      return () => void mounted.pop();
    },
  };
  let told: (given: unknown) => string = () => "";
  const loader = { import: () => Promise.resolve(tool), unwrapExports: (exports: unknown) => exports };
  context.provide("loader", loader);
  context.provide("systemPrompt", {
    context: ({ text }: { text: typeof told }) => (told = text),
    variable: () => undefined,
  });
  context.provide("tools", { register: () => undefined });
  const offers = {
    name: "offers",
    inject: [SERVICE],
    apply: (ctx: Context) => offerBots(ctx, "general", ({ id }) => id === "lead"),
  };
  const leading = context.use(offers);
  await leading;
  expect(mounted).toEqual([roster.presetsFor("general")]);

  const { id } = await roster.save(roster.draft(COOK));
  await Bun.sleep(10);
  expect(mounted).toEqual([expect.arrayContaining([presetOf(id)]) as string[]]);
  expect(told({ agent: { id: "lead" } })).toContain("- Cook: what to eat.");
  expect(told({ agent: { id: "member" } })).toBe("");
  // The list of them is the same.
  await roster.save({ ...roster.draft(COOK), botId: id, instructions: "No meat" });
  await roster.archive(id, true);
  await Bun.sleep(10);
  expect(mounted).toEqual([roster.presetsFor("general")]);
  await leading.dispose();
  expect(mounted).toEqual([]);
});

test.each([
  ["a Space's own", undefined, "HOW TO LEAD", [["schedule_list"]], [["session-1", true]]],
  ["a member's", "subagent", "HOW TO WORK", [["subagent", "present"]], []],
] as const)("%s agent is told what it is", async (_, origin, role, denied, teams) => {
  const context = new Context();
  const variables = new Map<string, (context: unknown) => string>();
  const teamModes: unknown[] = [];
  context.provide("systemPrompt", {
    variable: (id: string, text: () => string) => variables.set(id, text),
    context: () => undefined,
  });
  context.provide("tools", { register: () => undefined });
  context.provide("loader", {
    import: () => Promise.resolve({ name: "subagent", apply: () => undefined }),
    unwrapExports: (exports: unknown) => exports,
  });
  context.provide(SERVICE, { presetsFor: () => [], changes: new EventEmitter() });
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
