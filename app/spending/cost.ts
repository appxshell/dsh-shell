// What something cost, in words. It is an estimate by DeepSeek's published prices, so it is never said to be exact.

import type { Spending } from "@appxshell/dsh-protocol/dsh";
import { locale } from "nsh";
import { t } from "nsh/i18n";

const SMALLEST = 0.01;

export function costOf({ cny, usd, incomplete }: Pick<Spending, "cny" | "usd" | "incomplete">): string {
  // DeepSeek charges in yuan in China and in dollars elsewhere, and doesn't tell dsh which.
  const [sign, amount] = isInChina() ? ["¥", cny] : ["$", usd];
  const say = (sum: number) => sign + sum.toFixed(2);
  if (incomplete) return amount < SMALLEST ? t("spending.unknown") : t("spending.more", { sum: say(amount) });
  if (amount === 0) return say(0);
  return amount < SMALLEST ? t("spending.less", { sum: say(SMALLEST) }) : t("spending.about", { sum: say(amount) });
}

/** By where the person's system says that they are, whatever language they read. */
const isInChina = () => locale().endsWith("-CN");
