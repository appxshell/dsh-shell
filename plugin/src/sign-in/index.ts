// How the DSH Shell server on this computer finds this dsh and signs in to it, with nobody passing on the address and
// the launch token that dsh prints. The other side is `server/src/dsh/running.rs`.
//
// While dsh runs, a file in dsh's folder says where it answers and holds a secret made for this run. The server first
// has dsh prove that it knows the secret, then sends it with every request.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Context } from "@deepseek-ai/cordis";
import type { ProfileContext } from "@deepseek-ai/dsh-app-boot";
import type { AuthenticationProvider, ConnectionTrustRequest } from "@deepseek-ai/dsh-client-connection";
import type { AppReady } from "@deepseek-ai/dsh-cmdline";
import type { WebServer } from "@deepseek-ai/dsh-host-webserver";

/** What the server reads. */
export interface RunningDsh {
  /** For example `http://127.0.0.1:3080`. */
  origin: string;
  secret: string;
  /** In milliseconds since 1970. The server takes the latest when several run on one folder. */
  startedAt: number;
}

/** Inside dsh's folder, where upstream keeps what is lost without harm. */
export const FOLDER = join("state", "dsh-shell", "running");
/** Where dsh proves that it knows the secret. */
export const PROOF_PATH = "/dsh-shell/proof";
/** What carries the secret to dsh. */
export const COOKIE = "dsh-shell-server";

export const name = "dsh-shell:sign-in";

/** All of them exist only in a dsh that serves over HTTP. In any other, this waits and does nothing. */
export const inject = ["appReady", "connection", "connection.authentication", "profileContext", "webServer"];

export function apply(ctx: Context): void {
  const { origin, local } = address(ctx.webServer);
  if (!local) {
    ctx.logger.warn(`The DSH Shell server can't use this dsh at ${origin}: it needs http on 127.0.0.1 or [::1]`);
    return;
  }

  const secret = randomBytes(32).toString("base64url");
  const peer = ctx.connection.createPeer({ principal: { kind: "owner" } });
  ctx.connection.authentication.register({
    authenticate: (request) => (carries(request, secret) ? peer : undefined),
  } satisfies AuthenticationProvider);

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: PROOF_PATH,
        auth: "anonymous",
        resource: (request) => Promise.resolve(answer(new URL(request.url).searchParams.get("challenge"), secret)),
      }),
    "dsh-shell: proof route",
  );

  ctx.effect(() => {
    const { home }: ProfileContext = ctx.profileContext;
    const ready: AppReady | undefined = ctx.appReady;
    const folder = join(home, FOLDER);
    const file = join(folder, `${process.pid}.json`);
    let published = Promise.resolve();
    // Before that, dsh turns event streams away.
    const cancel = ready?.onReady(() => {
      published = publish(folder, file, { origin, secret, startedAt: Date.now() }).catch((error: unknown) => {
        ctx.logger.warn("The DSH Shell server can't find this dsh, because its file can't be written", error);
      });
    });
    return async () => {
      cancel?.();
      await published;
      await rm(file, { force: true });
    };
  }, "dsh-shell: running file");
}

/** Shows the knowledge of the secret without telling it. */
export function proof(secret: string, challenge: string): string {
  return createHmac("sha256", secret).update(challenge).digest("hex");
}

function answer(challenge: string | null, secret: string): Response {
  if (challenge === null || !/^[0-9a-f]{64}$/.test(challenge)) return new Response(null, { status: 400 });
  return new Response(proof(secret, challenge), { headers: { "cache-control": "no-store" } });
}

function address(webServer: WebServer): { origin: string; local: boolean } {
  const origin = webServer.getOrigin();
  const { protocol, hostname } = new URL(origin);
  return { origin, local: protocol === "http:" && (hostname === "[::1]" || hostname.startsWith("127.")) };
}

function carries({ headers }: ConnectionTrustRequest, secret: string): boolean {
  const cookie = headers instanceof Headers ? headers.get("cookie") : headers["cookie"];
  if (typeof cookie !== "string") return false;
  const expected = Buffer.from(secret);
  return cookie.split(";").some((pair) => {
    const [key, value = ""] = pair.trim().split("=", 2);
    const actual = Buffer.from(value);
    return key === COOKIE && actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

async function publish(folder: string, file: string, running: RunningDsh): Promise<void> {
  // Only this user may read it. Windows has no such modes; there the file is as private as the folder dsh is in.
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await chmod(folder, 0o700);
  await forgetDead(folder);

  // The server must never read half a file.
  const draft = `${file}.tmp`;
  await rm(draft, { force: true });
  await writeFile(draft, JSON.stringify(running), { mode: 0o600, flag: "wx" });
  await rename(draft, file);
}

/** Removes the files of dsh processes that were killed before they could remove their own. */
async function forgetDead(folder: string): Promise<void> {
  const dead = (await readdir(folder)).filter((entry) => !isAlive(Number.parseInt(entry, 10)));
  await Promise.all(dead.map((entry) => rm(join(folder, entry), { force: true })));
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    // Someone else's process with the same id: nothing tells that ours is gone, and the server finds out anyway.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
