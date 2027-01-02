// What DeepSeek charges for its models, as it publishes it. dsh says how much of a model was used and never what that
// costs, so this is looked up by hand: https://api-docs.deepseek.com/quick_start/pricing in dollars, and under zh-cn/ in
// yuan. The peak is twice as much as the rest of the time. Its exception, China's public holidays, isn't known here.

import type { TokenUsage } from "@deepseek-ai/dsh-llm";

/** When that was looked up last. */
export const PRICES_OF = "2027-01-02";

/** For a million tokens, off the peak. */
interface Price {
  /** Of what the model was told, the part that it had read before. */
  known: number;
  /** The rest of it. */
  read: number;
  written: number;
}

const FLASH = {
  cny: { known: 0.02, read: 1, written: 4 },
  usd: { known: 0.003, read: 0.15, written: 0.6 },
};
const PRO = {
  cny: { known: 0.15, read: 4.5, written: 13.5 },
  usd: { known: 0.022, read: 0.66, written: 1.98 },
};
const PRICES = new Map(
  Object.entries({
    "deepseek-flash": FLASH,
    "deepseek-v4-flash": FLASH,
    "deepseek-v4-flash-vision-exp": FLASH,
    "deepseek-v4-pro": PRO,
  }),
);
/** Dsh's names for the ways to DeepSeek: with a key, and signed in to an account. */
const PROVIDERS = new Set(["deepseek-official", "deepseek-account"]);

/** What a model was used for. */
export interface Used {
  provider: string;
  model: string;
  usage: TokenUsage;
  /** In milliseconds. */
  at: number;
}

/** What that comes to in each currency, if its price is known. */
export function priceOf({ provider, model, usage, at }: Used): { cny: number; usd: number } | undefined {
  const price = PROVIDERS.has(provider) ? PRICES.get(model) : undefined;
  if (price === undefined) return undefined;
  const { inputTokens, cacheReadTokens = 0, cacheWriteTokens = 0, outputTokens } = usage;
  const times = (isPeak(at) ? 2 : 1) / 1_000_000;
  const sum = ({ known, read, written }: Price) =>
    (cacheReadTokens * known + (inputTokens + cacheWriteTokens) * read + outputTokens * written) * times;
  return { cny: sum(price.cny), usd: sum(price.usd) };
}

/** From Monday to Friday, 9 to 12 and 14 to 18 o'clock in Beijing. */
function isPeak(at: number): boolean {
  const time = new Date(at);
  const [day, hour] = [time.getUTCDay(), time.getUTCHours()];
  return day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}
