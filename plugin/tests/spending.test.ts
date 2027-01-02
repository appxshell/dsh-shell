import { expect, test } from "bun:test";

import { priceOf } from "../src/spending/prices.ts";

const USED = {
  provider: "deepseek-official",
  model: "deepseek-flash",
  usage: { inputTokens: 1_000_000, cacheReadTokens: 1_000_000, outputTokens: 1_000_000 },
};
const at = (time: string) => priceOf({ ...USED, at: Date.parse(time) });

test("what was read before costs less than what is new, and what is written the most", () => {
  const [known, read, written] = (["cacheReadTokens", "inputTokens", "outputTokens"] as const).map((kind) => {
    const usage = { inputTokens: 0, outputTokens: 0, [kind]: 1_000_000 };
    return priceOf({ ...USED, usage, at: Date.parse("2027-01-02T00:00:00Z") })?.cny;
  });
  expect([known, read, written]).toEqual([0.02, 1, 4]);
});

test("the peak is on working days in Beijing, and costs twice as much", () => {
  // A Monday: at 8:59, at 9, at 12, at 14 and at 18 o'clock there.
  const times = ["00:59", "01:00", "04:00", "06:00", "10:00"].map((time) => at(`2027-01-04T${time}:00Z`)?.cny);
  expect(times.map((price) => price?.toFixed(2))).toEqual(["5.02", "10.04", "5.02", "10.04", "5.02"]);
  expect(at("2027-01-03T01:00:00Z")?.usd.toFixed(3)).toBe("0.753");
});

test("nothing is said of the price of other models", () => {
  expect(priceOf({ ...USED, model: "deepseek-next", at: 0 })).toBeUndefined();
  expect(priceOf({ ...USED, provider: "someone-else", at: 0 })).toBeUndefined();
});
