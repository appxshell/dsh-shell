// What the person types to add an MCP server, as what upstream's client takes. Whatever can be a secret is kept apart, for
// dsh's store of credentials, and upstream puts it in where the configuration names it.

import type { AddMcpServerRequest } from "@appxshell/dsh-protocol/dsh";
import type { ConfigInput } from "@deepseek-ai/dsh-mcp-client";
import { RemoteError } from "@deepseek-ai/dsh-typert-protocol";

export interface Described {
  /** With a reference in place of each secret. */
  config:
    | Omit<Extract<ConfigInput, { transport: "stdio" }>, "serverName">
    | Omit<Extract<ConfigInput, { transport: "streamable-http" }>, "serverName">;
  /** What the person is shown of where it is. */
  at: { case: "commandLine" | "url"; value: string };
  /** By the references. */
  secrets: Map<string, string>;
}

/** What is shown of a secret. */
const DOTS = "•••";

/** `reference` begins the name of each secret, which has letters, digits and `_` alone. */
export function describe({ at, secrets: given }: AddMcpServerRequest, reference: string): Described {
  const secrets = new Map<string, string>();
  const keep = (secret: string): string => {
    const name = `${reference}_${secrets.size + 1}`;
    secrets.set(name, secret);
    return `\${credential:${name}}`;
  };
  // The typed text would otherwise get at any credential that dsh has.
  if (at.value?.includes("${") === true) throw invalid("It can't have ${ in it");
  const named = (pattern: RegExp, what: string) =>
    Object.fromEntries(
      Object.entries(given).map(([name, secret]) => {
        if (!pattern.test(name)) throw invalid(`"${name}" can't be the name of ${what}`);
        if (secret === "") throw invalid(`"${name}" is empty`);
        return [name, keep(secret)];
      }),
    );

  switch (at.case) {
    case "commandLine": {
      const [command, ...typed] = words(at.value);
      if (command === undefined) throw invalid("There is no program to run");
      const hidden = typed.map((word, place) => mayBeSecret(word, typed[place - 1]));
      const args = typed.map((word, place) => (hidden[place] === true ? keep(word) : word));
      const shown = typed.map((word, place) => (hidden[place] === true ? DOTS : word));
      const env = named(/^[A-Za-z_][A-Za-z0-9_]*$/, "a variable");
      return {
        config: { transport: "stdio", command, args, env, expandTemplates: true },
        at: { case: at.case, value: [command, ...shown].join(" ") },
        secrets,
      };
    }
    case "url": {
      const url = addressOf(at.value);
      // What comes after the path is where many services want a key.
      const bare = url.username === "" && url.password === "" && url.search === "" && url.hash === "";
      const headers = named(/^[\w!#$%&'*+.^`|~-]+$/, "a header");
      return {
        config: { transport: "streamable-http", url: bare ? url.href : keep(url.href), headers, expandTemplates: true },
        at: { case: at.case, value: url.origin + url.pathname },
        secrets,
      };
    }
    case undefined:
      throw invalid("It says neither which program to run nor at which address the server is");
  }
}

/** The references in a configuration that are ours. */
export function referencesIn(config: object, reference: string): string[] {
  const all = JSON.stringify(config).matchAll(/\$\{credential:(\w+)\}/g);
  return [...all].flatMap(([, name]) => (name?.startsWith(`${reference}_`) === true ? [name] : []));
}

function addressOf(text: string): URL {
  const url = URL.parse(text.trim());
  if (url === null) throw invalid("That isn't an address");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw invalid("The address has to begin with https://");
  }
  return url;
}

/** Splits a command line at its spaces, but not within quotation marks. A `\` is only itself, as in paths on Windows. */
function words(line: string): string[] {
  const found = [...line.matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map(([word]) => word);
  if (/["']/.test(line.replaceAll(/"[^"]*"|'[^']*'/g, ""))) throw invalid("A quotation mark is missing");
  return found.map((word) =>
    word.replaceAll(/"([^"]*)"|'([^']*)'/g, (_, one?: string, other?: string) => one ?? other ?? ""),
  );
}

const NAMES_SECRET = /key|token|secret|passw|auth|bearer|credential/i;

/**
 * Whether an argument may be a secret: it or the option before it is named like one, or it looks like a key, which is
 * long, has letters and digits, and is no path, address or package. It only decides what is kept out of sight.
 */
function mayBeSecret(word: string, before = ""): boolean {
  if (/^-{1,2}[\w-]+$/.test(word)) return false;
  if (NAMES_SECRET.test(word) && /[=:\s]/.test(word)) return true;
  if (/^-{1,2}/.test(before) && NAMES_SECRET.test(before) && !before.includes("=")) return true;
  return /^[\w+=-]{20,}$/.test(word) && /\d/.test(word) && /[a-z]/i.test(word);
}

function invalid(message: string): RemoteError {
  return new RemoteError("InvalidParamsError", message, {});
}
