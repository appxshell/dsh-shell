import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Context } from "@deepseek-ai/cordis";
import type { AuthenticationProvider } from "@deepseek-ai/dsh-client-connection";
import type { WebResourceRoute } from "@deepseek-ai/dsh-host-webserver";

import * as SignIn from "../src/sign-in/index.ts";

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "dsh-shell-"));
});
afterEach(() => rm(home, { recursive: true }));

/** The services of dsh that the plugin uses, for a dsh that answers at `origin` and is up at once. */
async function load(origin: string) {
  const providers: AuthenticationProvider[] = [];
  const routes: WebResourceRoute[] = [];
  const connection = {
    authentication: { register: (provider: AuthenticationProvider) => providers.push(provider) },
    createPeer: ({ principal }: { principal: unknown }) => ({ principal }),
  };
  const services = {
    appReady: { onReady: (listener: () => void) => (listener(), () => {}) },
    connection,
    "connection.authentication": connection.authentication,
    profileContext: { home },
    webServer: { getOrigin: () => origin, register: (route: WebResourceRoute) => (routes.push(route), () => {}) },
  };
  const context = new Context();
  for (const [name, service] of Object.entries(services)) context.provide(name, service);
  const plugin = await context.plugin(SignIn);
  return { plugin, providers, routes };
}

const folder = () => join(home, SignIn.FOLDER);

/** Waits for the file, which is written after the plugin has loaded. */
async function told(): Promise<SignIn.RunningDsh> {
  const file = Bun.file(join(folder(), `${process.pid}.json`));
  if (await file.exists()) return (await file.json()) as SignIn.RunningDsh;
  await Bun.sleep(1);
  return told();
}

test("the proof is the one the server expects", () => {
  // The server's test in `server/src/dsh/running.rs` has the same three values.
  expect(SignIn.proof("a-secret", "0123456789abcdef".repeat(4))).toBe(
    "d929d734ded1e228f88b25a6086753ff63de06ac2d7de4f1922118b6a7d3193d",
  );
});

test("the secret in the file opens dsh, and nothing else does", async () => {
  const { providers, routes } = await load("http://127.0.0.1:3080");
  const { origin, secret } = await told();
  expect(origin).toBe("http://127.0.0.1:3080");

  const [provider] = providers;
  const owner = { principal: { kind: "owner" } };
  const opens = (cookie?: string) => provider?.authenticate({ headers: { cookie } });
  expect(opens(`${SignIn.COOKIE}=${secret}`)).toMatchObject(owner);
  expect(opens(`other=1; ${SignIn.COOKIE}=${secret}`)).toMatchObject(owner);
  for (const cookie of [undefined, "", secret, `other=${secret}`, `${SignIn.COOKIE}=`, `${SignIn.COOKIE}=${secret}a`]) {
    expect(opens(cookie)).toBeUndefined();
  }

  const ask = async (query: string) => {
    const response = await routes[0]?.resource(new Request(`${origin}${SignIn.PROOF_PATH}${query}`));
    return { status: response?.status, text: await response?.text() };
  };
  const challenge = "ab".repeat(32);
  expect(await ask(`?challenge=${challenge}`)).toEqual({ status: 200, text: SignIn.proof(secret, challenge) });
  const refused = await Promise.all(["", "?challenge=", "?challenge=short"].map(ask));
  expect(refused.map(({ status }) => status)).toEqual([400, 400, 400]);
});

test("the file goes when the plugin does, and those of killed processes go when it comes", async () => {
  await mkdir(folder(), { recursive: true });
  // No system gives out an id this high.
  await writeFile(join(folder(), "2147483647.json"), "{}");
  const { plugin } = await load("http://[::1]:3080");
  await told();
  expect(await readdir(folder())).toEqual([`${process.pid}.json`]);

  await plugin.dispose();
  expect(await readdir(folder())).toEqual([]);
});

test.each(["http://192.168.1.4:3080", "https://127.0.0.1:3080"])(
  "%s, which the server can't use, is left alone",
  async (origin) => {
    const { providers, routes } = await load(origin);
    expect([...providers, ...routes]).toEqual([]);
    expect(await readdir(home)).toEqual([]);
  },
);
