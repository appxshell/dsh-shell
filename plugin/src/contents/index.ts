// What the person has put into a Space: MCP servers and skills. Kept in dsh's storage, but for the secrets, which dsh's
// store of credentials has.

import { EventEmitter } from "node:events";

import {
  type AddMcpServerRequest,
  type McpServer,
  McpServerSchema,
  type Skill,
  SkillSchema,
  type SpaceContents,
  SpaceContentsSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { CredentialProvider, CredentialRef } from "@deepseek-ai/dsh-credentials";
import type { ConfigInput, McpClientHost } from "@deepseek-ai/dsh-mcp-client";
import type { Domain, DomainFacility, DomainSpec } from "@deepseek-ai/dsh-storage-domain";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";
import * as z from "zod";

import { describe, referencesIn } from "./mcp-servers.ts";

/** The services of dsh that `Contents` uses. */
export const inject = ["credentials", "storageDomain"];

const CONTENTS = {
  name: "dsh_shell_contents",
  version: 1,
  layout: "per-record",
  tables: {
    /** By the Spaces' ids: `SpaceContents` as proto JSON, and upstream's configuration of each server by its id. */
    spaces: { valueSchema: z.object({ contents: z.json(), configs: z.record(z.string(), z.json()) }) },
  },
} as const satisfies DomainSpec;

/** A newer version of the plugin may have written more than this one knows. */
const FROM_ANY_VERSION = { ignoreUnknownFields: true };

/** The first start of a server often has to fetch it. */
const TRIED_WITHIN = 90_000;
/** Each server is a program for every agent at work, and each skill a line in what all of them read. */
const MOST = 20;
const LONGEST_TITLE = 80;
const LONGEST_TEXT = 50_000;

interface Kept {
  contents: SpaceContents;
  /** How upstream's client reaches each server, by its id. */
  configs: Record<string, ConfigInput>;
}

export class Contents {
  /** Says `change` when something in a Space is other than before, and it is kept. */
  readonly changes = new EventEmitter<{ change: [SpaceContents] }>();

  readonly #ctx: Context;
  readonly #domain: Domain<typeof CONTENTS>;
  readonly #spaces = new Map<string, Kept>();
  /** The ids of the servers that are being tried, each with its Space's. */
  readonly #trying = new Set<string>();

  private constructor(ctx: Context, domain: Domain<typeof CONTENTS>) {
    this.#ctx = ctx;
    this.#domain = domain;
    ctx.on("workspace/session-deleted", async ({ sessionIds }) => {
      await Promise.all(sessionIds.map((id) => this.#forget(id)));
    });
  }

  static async open(ctx: Context): Promise<Contents> {
    const storage: DomainFacility = ctx.storageDomain;
    const contents = new Contents(ctx, await storage.open(CONTENTS));
    for (const [id, { contents: json, configs }] of contents.#domain.table("spaces").entries()) {
      contents.#spaces.set(id, {
        contents: fromJson(SpaceContentsSchema, json, FROM_ANY_VERSION),
        configs: configs as unknown as Record<string, ConfigInput>,
      });
    }
    return contents;
  }

  of(spaceId: string): Kept {
    return this.#spaces.get(spaceId) ?? { contents: create(SpaceContentsSchema, { spaceId }), configs: {} };
  }

  /** Adds a server once it has answered. One that doesn't leaves nothing behind. */
  async addServer(request: AddMcpServerRequest): Promise<SpaceContents> {
    const { spaceId, secrets: given, onlyReads } = request;
    const title = titleOf(request.title);
    const { mcpServers } = this.of(spaceId).contents;
    full(mcpServers);
    const id = idFor(
      title,
      "tools",
      (one) => mcpServers.some((server) => server.id === one) || this.#trying.has(`${spaceId}/${one}`),
    );
    const { config: described, at, secrets } = describe(request, referenceOf(spaceId, id));
    const config: ConfigInput = { ...described, serverName: id };
    this.#trying.add(`${spaceId}/${id}`);
    try {
      await this.#keepSecrets(secrets);
      const tools = await this.#toolsOf(config);
      const server = create(McpServerSchema, { id, title, at, secretNames: Object.keys(given), tools, onlyReads });
      const now = this.of(spaceId);
      return await this.#keep({
        contents: { ...now.contents, mcpServers: [...now.contents.mcpServers, server] },
        configs: { ...now.configs, [id]: config },
      });
    } catch (error) {
      await this.#dropSecrets([...secrets.keys()]);
      throw error;
    } finally {
      this.#trying.delete(`${spaceId}/${id}`);
    }
  }

  async removeServer(spaceId: string, id: string): Promise<SpaceContents> {
    const { contents, configs } = this.of(spaceId);
    const { [id]: config, ...others } = configs;
    const mcpServers = contents.mcpServers.filter((server) => server.id !== id);
    const now = await this.#keep({ contents: { ...contents, mcpServers }, configs: others });
    if (config !== undefined) await this.#dropSecrets(referencesIn(config, referenceOf(spaceId, id)));
    return now;
  }

  saveSkill(spaceId: string, { id: known, title: typed, description, instructions }: Skill): Promise<SpaceContents> {
    const title = titleOf(typed);
    for (const text of [description, instructions]) {
      if (text.trim() === "") throw invalid("A skill has to say what it is for and what to do");
      if (text.length > LONGEST_TEXT) throw invalid(`It can have ${LONGEST_TEXT} characters at most`);
    }
    const { contents, configs } = this.of(spaceId);
    const { skills } = contents;
    const id = known === "" ? idFor(title, "skill", (one) => skills.some((skill) => skill.id === one)) : known;
    const skill = create(SkillSchema, { id, title, description, instructions });
    if (known === "") full(skills);
    else if (!skills.some((one) => one.id === known)) throw invalid(`There is no skill "${known}"`);
    const now = known === "" ? [...skills, skill] : skills.map((one) => (one.id === known ? skill : one));
    return this.#keep({ contents: { ...contents, skills: now }, configs });
  }

  removeSkill(spaceId: string, id: string): Promise<SpaceContents> {
    const { contents, configs } = this.of(spaceId);
    return this.#keep({
      contents: { ...contents, skills: contents.skills.filter((skill) => skill.id !== id) },
      configs,
    });
  }

  close(): Promise<void> {
    return this.#domain.close();
  }

  async #keep(kept: Kept): Promise<SpaceContents> {
    const { contents, configs } = kept;
    this.#spaces.set(contents.spaceId, kept);
    const json = { contents: toJson(SpaceContentsSchema, contents), configs: configs as Record<string, never> };
    await this.#domain.table("spaces").put(contents.spaceId, json);
    this.changes.emit("change", contents);
    return contents;
  }

  async #forget(spaceId: string): Promise<void> {
    const kept = this.#spaces.get(spaceId);
    if (kept === undefined) return;
    this.#spaces.delete(spaceId);
    await this.#domain.table("spaces").delete(spaceId);
    const references = Object.entries(kept.configs).flatMap(([id, one]) => referencesIn(one, referenceOf(spaceId, id)));
    await this.#dropSecrets(references);
  }

  /** Starts a server, or asks at its address, and returns what it can do. */
  async #toolsOf(input: ConfigInput): Promise<string[]> {
    const host: McpClientHost | undefined = this.#ctx.get("mcpClientHost");
    if (host === undefined) throw new RemoteError("UnsupportedOperationError", "This dsh has no MCP client", {});
    const answer = await host.probe(host.validate(input, ["server"]), { timeoutMs: TRIED_WITHIN });
    // Upstream leaves every secret out of it.
    if (!answer.ok) throw new RemoteError("dshServerFailedError", answer.message, {});
    return [...answer.toolNames];
  }

  async #keepSecrets(secrets: Map<string, string>): Promise<void> {
    const credentials: CredentialProvider = this.#ctx.credentials;
    for (const [name, secret] of secrets) {
      // eslint-disable-next-line no-await-in-loop -- they go into one file
      await credentials.set(name as CredentialRef, secret);
    }
  }

  async #dropSecrets(names: string[]): Promise<void> {
    const credentials: CredentialProvider = this.#ctx.credentials;
    for (const name of names) {
      // eslint-disable-next-line no-await-in-loop -- as above
      await credentials.unset(name as CredentialRef);
    }
  }
}

/** What the names of a server's secrets begin with. */
function referenceOf(spaceId: string, id: string): string {
  return `DSH_SHELL_${spaceId}_${id}`.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_");
}

/** From what the person calls it, when that has letters that upstream takes, which are the English ones. */
function idFor(title: string, otherwise: string, taken: (id: string) => boolean): string {
  const plain = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, 24);
  const name = plain.replaceAll(/^-+|-+$/g, "") || otherwise;
  let id = name;
  for (let more = 2; taken(id); more += 1) id = `${name}-${more}`;
  return id;
}

function titleOf(typed: string): string {
  const title = typed.trim();
  if (title === "") throw invalid("It has no name");
  if (title.length > LONGEST_TITLE) throw invalid(`A name can have ${LONGEST_TITLE} characters at most`);
  return title;
}

function full(things: McpServer[] | Skill[]): void {
  if (things.length >= MOST) throw invalid(`A Space can have ${MOST} of them at most`);
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
