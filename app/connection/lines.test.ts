import { expect, test } from "nsh/test";

import { lines } from "./lines";

function pieces(...all: number[][]) {
  const left = all.map((piece) => new Uint8Array(piece));
  return lines(() => Promise.resolve(left.shift() ?? null));
}

test("lines come whole, however their bytes are cut", async () => {
  const bytes = [...new TextEncoder().encode("一\ntwo\nthree\nbroken o")];
  // The first cut goes through a character.
  const next = pieces(bytes.slice(0, 2), bytes.slice(2, 9), bytes.slice(9));
  expect([await next(), await next(), await next(), await next()]).toEqual(["一", "two", "three", null]);
});
